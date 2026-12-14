import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  dispatch: vi.fn(),
  prisma: {
    assignment: { findMany: vi.fn() },
    programSlot: { findMany: vi.fn() },
    departmentMember: { findMany: vi.fn() },
    notificationLog: { findMany: vi.fn() },
    churchSettings: { findFirst: vi.fn() },
  },
}));

vi.mock('@revezo/db', () => ({
  prisma: h.prisma,
  createConfirmationTokenWithAudit: vi.fn().mockResolvedValue({ rawToken: 'tok' }),
}));
vi.mock('@/services/notifications/dispatcher', () => ({
  notificationDispatcher: { dispatch: h.dispatch },
}));

import { GET } from '../src/app/api/cron/reminders/route';

const hoursAhead = (n: number) => new Date(Date.now() + n * 3600_000);

const managerRow = (userId: string, churchId: string | null, over: Record<string, unknown> = {}) => ({
  departmentId: 'd1',
  user: {
    id: userId,
    name: 'Gestor ' + userId,
    email: `${userId}@example.com`,
    phonePrimary: null,
    preferredChannel: 'EMAIL',
    optOutWhatsapp: false,
    optOutEmail: false,
    optOutPush: false,
    optOutSms: true,
    status: 'ACTIVE',
    churchId,
    ...over,
  },
});

const slotRow = (id: string, active: number, required: number, over: Record<string, unknown> = {}) => ({
  id,
  startsAt: hoursAhead(48),
  endsAt: hoursAhead(50),
  requiredCount: required,
  departmentId: 'd1',
  title: 'Banda',
  program: { title: 'Culto' },
  department: { name: 'Louvor', churchId: 'c1' },
  function: { name: 'Baixo' },
  assignments: Array.from({ length: active }, (_, i) => ({ id: `${id}-a${i}` })),
  ...over,
});

describe('/api/cron/reminders: alerta OPEN_SLOT e idempotência', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.prisma.assignment.findMany.mockResolvedValue([]);
    h.prisma.notificationLog.findMany.mockResolvedValue([]);
    h.dispatch.mockResolvedValue({ success: true, channel: 'email' });
  });

  it('notifica gestores da mesma igreja uma vez por vaga, com dedupeKey e kind OPEN_SLOT', async () => {
    h.prisma.programSlot.findMany.mockResolvedValue([slotRow('s1', 1, 2), slotRow('cheio', 2, 2)]);
    h.prisma.departmentMember.findMany.mockResolvedValue([
      managerRow('m1', 'c1'),
      managerRow('m-outra-igreja', 'c2'),
    ]);

    const res = await GET(new NextRequest('http://localhost:3000/api/cron/reminders'));
    const data = await res.json();

    expect(data.openSlots).toMatchObject({ processed: 1, successCount: 1, failureCount: 0 });
    expect(h.dispatch).toHaveBeenCalledTimes(1);
    const arg = h.dispatch.mock.calls[0][0];
    expect(arg.kind).toBe('OPEN_SLOT');
    expect(arg.dedupeKey).toBe('open-slot:s1:m1');
    expect(arg.recipient.userId).toBe('m1');
    expect(arg.message.bodyText).not.toContain('!');
  });

  it('links usam APP_URL e ignoram o header Host (host header injection)', async () => {
    const original = process.env.APP_URL;
    process.env.APP_URL = 'https://app.revezo.test/';
    try {
      h.prisma.programSlot.findMany.mockResolvedValue([slotRow('s1', 0, 1)]);
      h.prisma.departmentMember.findMany.mockResolvedValue([managerRow('m1', 'c1')]);

      await GET(new NextRequest('http://localhost:3000/api/cron/reminders', { headers: { host: 'atacante.example' } }));

      const serialized = JSON.stringify(h.dispatch.mock.calls[0][0].message);
      expect(serialized).toContain('https://app.revezo.test/escalas?aba=vagas');
      expect(serialized).not.toContain('atacante.example');
    } finally {
      if (original === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = original;
    }
  });

  it('produção sem CRON_SECRET: resposta não cita o nome da variável', async () => {
    const env = { node: process.env.NODE_ENV, secret: process.env.CRON_SECRET };
    (process.env as Record<string, string>).NODE_ENV = 'production';
    delete process.env.CRON_SECRET;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await GET(new NextRequest('http://localhost:3000/api/cron/reminders'));
      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toContain('CRON_SECRET');
    } finally {
      (process.env as Record<string, string>).NODE_ENV = env.node as string;
      if (env.secret !== undefined) process.env.CRON_SECRET = env.secret;
    }
  });

  it('erro técnico ao processar um envio não vai ao corpo da resposta (só ao log)', async () => {
    const tecnico = 'PrismaClientKnownRequestError: relation "x" does not exist';
    h.prisma.assignment.findMany.mockRejectedValue(new Error(tecnico));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(new NextRequest('http://localhost:3000/api/cron/reminders'));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('Prisma');
    expect(console.error).toHaveBeenCalled();
  });

  it('não reenvia quando a chave já está detida no banco', async () => {
    h.prisma.programSlot.findMany.mockResolvedValue([slotRow('s1', 0, 1)]);
    h.prisma.departmentMember.findMany.mockResolvedValue([managerRow('m1', 'c1')]);
    h.prisma.notificationLog.findMany.mockResolvedValue([{ dedupeKey: 'open-slot:s1:m1' }]);

    const data = await (await GET(new NextRequest('http://localhost:3000/api/cron/reminders'))).json();

    expect(h.dispatch).not.toHaveBeenCalled();
    expect(data.openSlots.processed).toBe(0);
  });

  it('segunda execução concorrente (dispatcher devolve duplicate) conta como ignorada, não como falha', async () => {
    h.prisma.programSlot.findMany.mockResolvedValue([slotRow('s1', 0, 1)]);
    h.prisma.departmentMember.findMany.mockResolvedValue([managerRow('m1', 'c1')]);
    h.dispatch.mockResolvedValue({ success: false, channel: 'email', duplicate: true });

    const data = await (await GET(new NextRequest('http://localhost:3000/api/cron/reminders'))).json();

    expect(data.openSlots).toMatchObject({ successCount: 0, failureCount: 0, skippedDuplicateCount: 1 });
  });

  it('lembretes D-1 enviam dedupeKey por escala e tipo, e duplicate não vira falha', async () => {
    h.prisma.programSlot.findMany.mockResolvedValue([]);
    h.prisma.assignment.findMany.mockResolvedValue([
      {
        id: 'asg1',
        userId: 'u1',
        status: 'PENDING',
        user: {
          name: 'Ana', email: 'a@x.com', phonePrimary: null, preferredChannel: 'EMAIL',
          optOutWhatsapp: false, optOutEmail: false, optOutPush: false, optOutSms: false,
        },
        slot: {
          startsAt: hoursAhead(30), endsAt: hoursAhead(32),
          program: { title: 'Culto' }, department: { name: 'Louvor' }, function: null,
        },
        logs: [],
      },
    ]);
    h.dispatch.mockResolvedValue({ success: false, channel: 'email', duplicate: true });

    const data = await (await GET(new NextRequest('http://localhost:3000/api/cron/reminders'))).json();

    expect(h.dispatch.mock.calls[0][0].dedupeKey).toBe('reminder:D1:asg1');
    expect(data).toMatchObject({ processed: 1, successCount: 0, failureCount: 0, skippedDuplicateCount: 1 });
  });

  it('falha ao buscar vagas abertas não derruba a resposta dos lembretes', async () => {
    h.prisma.programSlot.findMany.mockRejectedValue(new Error('db fora'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await GET(new NextRequest('http://localhost:3000/api/cron/reminders'));
    expect(res.status).toBe(200);
  });
});

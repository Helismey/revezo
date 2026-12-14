import { describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  unlink: vi.fn().mockResolvedValue({ openSlots: 0, substitutes: 0 }),
  funcoesValidas: new Set<string>(['f-louvor-1']),
}));

vi.mock('@revezo/db', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    department: {
      findMany: vi.fn(async ({ where }: any) =>
        ['dept-louvor', 'dept-midia']
          .filter((id) => where.id.in.includes(id))
          .map((id) => ({ id, churchId: 'igreja-1' }))
      ),
    },
    departmentFunction: {
      findMany: vi.fn(async ({ where }: any) =>
        where.id.in.filter((id: string) => mocks.funcoesValidas.has(id)).map((id: string) => ({ id }))
      ),
    },
  },
  createMemberWithAudit: vi.fn(),
  adminUpdateMemberWithAudit: vi.fn(),
}));
vi.mock('@/services/notifications/event-notifications', () => ({
  runAfterResponse: (_l: string, task: () => Promise<unknown>) => void task(),
  notifyMemberInvite: vi.fn(),
}));
vi.mock('@/services/notifications/unlink-notifications', () => ({
  notifyDepartmentUnlinkOutcome: mocks.unlink,
}));

import { PUT } from '../src/app/api/membros/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

const ativo = { status: 'ACTIVE' };
const perfis = {
  gestor: {
    ...ativo,
    id: 'u-gestor',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
  },
  anciao: { ...ativo, id: 'u-elder', globalRole: 'ELDER', churchId: 'igreja-1', departmentMemberships: [] },
  pastor: { ...ativo, id: 'u-pastor', globalRole: 'PASTOR', pastorChurchIds: ['igreja-1'], departmentMemberships: [] },
} as const;

function autenticar(nome: keyof typeof perfis) {
  const ctx = perfis[nome];
  vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: ctx.id } as any);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
}

function alvo(roles: Record<string, 'MANAGER' | 'MEMBER'>, id = 'alvo') {
  vi.mocked(db.prisma.user.findUnique).mockResolvedValue({
    id,
    globalRole: 'USER',
    churchId: 'igreja-1',
    email: 'alvo@x.com',
    status: 'ACTIVE',
    memberships: Object.entries(roles).map(([departmentId, role]) => ({ departmentId, role })),
  } as any);
}

const resultadoOk = (reprocessed = 0) =>
  ({
    user: { id: 'alvo', name: 'Alvo', email: 'alvo@x.com', globalRole: 'USER', status: 'ACTIVE' },
    reprocessedAssignmentsCount: reprocessed,
  }) as any;

const put = (body: Record<string, unknown>) =>
  PUT(new Request('http://x/api/membros', { method: 'PUT', body: JSON.stringify({ userId: 'alvo', ...body }) }));

describe('M4: gestor (USER) não altera e-mail, status nem papel global de outro gestor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.adminUpdateMemberWithAudit).mockResolvedValue(resultadoOk());
  });

  const camposSensiveis: [string, Record<string, unknown>][] = [
    ['e-mail', { email: 'novo@x.com' }],
    ['status', { status: 'INACTIVE' }],
    ['papel global', { globalRole: 'ELDER' }],
  ];

  for (const [nome, corpo] of camposSensiveis) {
    it(`gestor alterando ${nome} de outro gestor => 403 e nada gravado`, async () => {
      autenticar('gestor');
      alvo({ 'dept-louvor': 'MANAGER' });
      const res = await put(corpo);
      expect(res.status).toBe(403);
      expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
    });
  }

  it('ancião ainda altera e-mail e status de um gestor', async () => {
    autenticar('anciao');
    alvo({ 'dept-louvor': 'MANAGER' });
    expect((await put({ email: 'novo@x.com' })).status).toBe(200);
    expect((await put({ status: 'INACTIVE' })).status).toBe(200);
  });

  it('pastor ainda altera e-mail de um gestor', async () => {
    autenticar('pastor');
    alvo({ 'dept-louvor': 'MANAGER' });
    expect((await put({ email: 'novo@x.com' })).status).toBe(200);
  });

  it('gestor continua editando nome/telefone de outro gestor e e-mail/status de simples membro', async () => {
    autenticar('gestor');
    alvo({ 'dept-louvor': 'MANAGER' });
    expect((await put({ name: 'Novo Nome', phonePrimary: '11999999999' })).status).toBe(200);

    alvo({ 'dept-louvor': 'MEMBER' });
    expect((await put({ email: 'novo@x.com', status: 'INACTIVE' })).status).toBe(200);
  });

  it('reenviar o mesmo e-mail/status (formulário completo) não conta como alteração', async () => {
    autenticar('gestor');
    alvo({ 'dept-louvor': 'MANAGER' });
    const res = await put({ name: 'Outro', email: 'ALVO@x.com', status: 'ACTIVE' });
    expect(res.status).toBe(200);
  });
});

describe('aviso de desvinculação também no PUT /api/membros', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    autenticar('anciao');
  });

  it('REMOVE com escalas reprocessadas dispara notifyDepartmentUnlinkOutcome por departamento', async () => {
    alvo({ 'dept-louvor': 'MEMBER', 'dept-midia': 'MEMBER' });
    vi.mocked(db.adminUpdateMemberWithAudit).mockResolvedValue(resultadoOk(2));

    const res = await put({ departmentUpdates: [{ departmentId: 'dept-louvor', action: 'REMOVE' }] });

    expect(res.status).toBe(200);
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
    expect(mocks.unlink).toHaveBeenCalledWith({ userId: 'alvo', departmentId: 'dept-louvor', actorId: 'u-elder' });
  });

  it('sem escalas reprocessadas, não notifica', async () => {
    alvo({ 'dept-louvor': 'MEMBER' });
    vi.mocked(db.adminUpdateMemberWithAudit).mockResolvedValue(resultadoOk(0));
    await put({ departmentUpdates: [{ departmentId: 'dept-louvor', action: 'REMOVE' }] });
    expect(mocks.unlink).not.toHaveBeenCalled();
  });
});

describe('B2: functionIds precisam pertencer ao departamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    autenticar('anciao');
    alvo({ 'dept-louvor': 'MEMBER' });
    vi.mocked(db.adminUpdateMemberWithAudit).mockResolvedValue(resultadoOk());
  });

  it('função de outro departamento => 400 e nada gravado', async () => {
    const res = await put({
      departmentUpdates: [{ departmentId: 'dept-louvor', action: 'UPDATE', functionIds: ['f-de-outro-dept'] }],
    });
    expect(res.status).toBe(400);
    expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
  });

  it('função do próprio departamento => 200', async () => {
    const res = await put({
      departmentUpdates: [{ departmentId: 'dept-louvor', action: 'UPDATE', functionIds: ['f-louvor-1'] }],
    });
    expect(res.status).toBe(200);
  });
});

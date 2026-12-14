import { describe, expect, it, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  dispatch: vi.fn(),
  prisma: {
    assignment: { findUnique: vi.fn() },
    departmentMember: { findMany: vi.fn() },
  },
}));

vi.mock('@revezo/db', () => ({
  prisma: h.prisma,
  createConfirmationTokenWithAudit: vi.fn().mockResolvedValue({ rawToken: 'tok' }),
}));
vi.mock('../src/services/notifications/dispatcher', () => ({
  notificationDispatcher: { dispatch: h.dispatch },
}));

import {
  notifyAutoSubstitution,
  notifyManagerOpenSlot,
} from '../src/services/notifications/swap-and-sub-notifications';

const XSS = '<img src=x onerror=alert(1)>';

const user = (id: string, name: string) => ({
  id,
  name,
  email: `${id}@x.com`,
  phonePrimary: null,
  preferredChannel: 'EMAIL',
  optOutWhatsapp: false,
  optOutEmail: false,
  optOutPush: false,
  optOutSms: false,
  status: 'ACTIVE',
});

const assignment = {
  id: 'a-sub',
  user: user('u-sub', XSS),
  slot: {
    departmentId: 'd1',
    title: 'Baixo',
    startsAt: new Date('2030-01-06T12:00:00Z'),
    endsAt: new Date('2030-01-06T14:00:00Z'),
    program: { title: 'Culto <b>noite</b>' },
    department: { name: 'Louvor <i>', churchId: 'c1' },
    function: { name: 'Baixo & Voz' },
  },
};

const gestor = { userId: 'm1', user: user('m1', 'Gestor <u>Um</u>') };

describe('M2: e-mails de substituição/vaga escapam HTML de nomes e motivo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.dispatch.mockResolvedValue({ success: true, channel: 'email' });
    h.prisma.assignment.findUnique.mockResolvedValue(assignment);
    h.prisma.departmentMember.findMany.mockResolvedValue([gestor]);
  });

  it('notifyAutoSubstitution: HTML do gestor sem tags injetadas; texto puro mantém o original', async () => {
    await notifyAutoSubstitution({ substituteAssignmentId: 'a-sub', reason: XSS, actorId: 'u1' });

    const calls = h.dispatch.mock.calls.map((c) => c[0]);
    const paraGestor = calls.find((c) => c.recipient.userId === 'm1');
    expect(paraGestor).toBeDefined();
    const html: string = paraGestor.message.bodyHtml;
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>noite');
    expect(html).not.toContain('<i>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Baixo &amp; Voz');
    // texto puro não é HTML: segue legível
    expect(paraGestor.message.bodyText).toContain('Louvor <i>');
  });

  it('notifyAutoSubstitution: o e-mail ao substituto não carrega tags (via templates do domínio)', async () => {
    await notifyAutoSubstitution({ substituteAssignmentId: 'a-sub', reason: XSS, actorId: 'u1' });
    const paraSubstituto = h.dispatch.mock.calls.map((c) => c[0]).find((c) => c.recipient.userId === 'u-sub');
    expect(paraSubstituto.message.bodyHtml).not.toContain('<img');
    expect(paraSubstituto.message.bodyHtml).not.toContain('<b>noite');
  });

  it('notifyManagerOpenSlot: motivo e nomes escapados no HTML', async () => {
    h.prisma.assignment.findUnique.mockResolvedValue({ ...assignment, id: 'a-orig' });
    await notifyManagerOpenSlot({ assignmentId: 'a-orig', reason: XSS });

    const arg = h.dispatch.mock.calls[0][0];
    expect(arg.message.bodyHtml).not.toContain('<img');
    expect(arg.message.bodyHtml).not.toContain('<b>noite');
    expect(arg.message.bodyHtml).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('notifyAutoSubstitution usa dedupeKey (idempotência por escala e destinatário)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.dispatch.mockResolvedValue({ success: true, channel: 'email' });
    h.prisma.assignment.findUnique.mockResolvedValue(assignment);
    h.prisma.departmentMember.findMany.mockResolvedValue([gestor]);
  });

  it('substituto e gestores recebem chaves próprias e estáveis', async () => {
    await notifyAutoSubstitution({ substituteAssignmentId: 'a-sub' });
    await notifyAutoSubstitution({ substituteAssignmentId: 'a-sub' });

    const chaves = h.dispatch.mock.calls.map((c) => c[0].dedupeKey);
    expect(chaves).toEqual([
      'auto-substitution:a-sub:u-sub',
      'auto-substitution-manager:a-sub:m1',
      'auto-substitution:a-sub:u-sub',
      'auto-substitution-manager:a-sub:m1',
    ]);
    // todas as chaves são distintas entre destinatários (substituto x gestor)
    expect(new Set(chaves).size).toBe(2);
  });
});

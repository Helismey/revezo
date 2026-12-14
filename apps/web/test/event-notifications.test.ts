import { describe, expect, it, vi, beforeEach } from 'vitest';
import { InMemoryRateLimiter } from '@revezo/domain';

// Tabela NotificationLog simulada com índice único em dedupeKey
const h = vi.hoisted(() => {
  const rows = new Map<string, { id: string; dedupeKey?: string; success: boolean }>();
  let seq = 0;
  const prisma: Record<string, any> = {
    featureFlag: { findMany: vi.fn().mockResolvedValue([]) },
    assignment: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    departmentMember: { findMany: vi.fn() },
    swapRequest: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    notificationLog: { findUnique: vi.fn(async () => null) },
  };
  return {
    rows,
    prisma,
    reset: () => {
      rows.clear();
      seq = 0;
    },
    next: () => `log-${++seq}`,
    createToken: vi.fn(async () => ({ rawToken: 'tok-confirmacao' })),
    resetToken: vi.fn(async () => ({ rawToken: 'tok-reset-secreto' })),
  };
});

vi.mock('@revezo/db', () => ({
  prisma: h.prisma,
  recordNotificationLog: vi.fn(),
  createConfirmationTokenWithAudit: h.createToken,
  requestPasswordResetToken: h.resetToken,
  reserveNotificationDelivery: vi.fn(async (p: any) => {
    for (const r of h.rows.values()) if (r.dedupeKey === p.dedupeKey) return { reserved: false };
    const id = h.next();
    h.rows.set(id, { id, dedupeKey: p.dedupeKey, success: false });
    return { reserved: true, id };
  }),
  completeNotificationDelivery: vi.fn(async (id: string) => {
    h.rows.get(id)!.success = true;
  }),
  releaseNotificationDelivery: vi.fn(async (id: string) => {
    const r = h.rows.get(id);
    if (r && !r.success) h.rows.delete(id);
  }),
}));

import { notificationDispatcher } from '../src/services/notifications/dispatcher';
import {
  notifyAssignmentScheduled,
  notifyAssignmentsApproved,
  notifyLeadersRecurringPrograms,
  notifyPasswordReset,
  notifyMemberInvite,
  EVENT_LOG_KIND,
} from '../src/services/notifications/event-notifications';
import {
  notifySwapOpenRequest,
  notifySwapResponded,
  notifySwapRejectedByManager,
  notifySwapCancelled,
  MAX_OPEN_SWAP_RECIPIENTS,
} from '../src/services/notifications/swap-event-notifications';

const send = vi.fn();
const baseUser = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Pessoa ${id}`,
  email: `${id}@example.com`,
  phonePrimary: null,
  status: 'ACTIVE',
  churchId: null,
  preferredChannel: 'EMAIL',
  optOutWhatsapp: true,
  optOutEmail: false,
  optOutPush: true,
  optOutSms: true,
  ...over,
});

const slot = {
  id: 's1',
  departmentId: 'd1',
  functionId: null,
  startsAt: new Date(Date.now() + 5 * 86400_000),
  endsAt: new Date(Date.now() + 5 * 86400_000 + 3600_000),
  title: 'Som',
  program: { title: 'Culto' },
  department: { name: 'Mídia', churchId: null },
  function: null,
};
const assignment = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  status: 'PENDING',
  approvedAt: null,
  user: baseUser('u1'),
  slot,
  ...over,
});

beforeEach(() => {
  h.reset();
  vi.clearAllMocks();
  send.mockReset().mockResolvedValue({ success: true, channel: 'email' });
  (notificationDispatcher as any).dailyLimiter = new InMemoryRateLimiter({ maxAttempts: 100, windowMs: 1000 });
  notificationDispatcher.registerChannel({ name: 'email', send } as any);
  h.prisma.featureFlag.findMany.mockResolvedValue([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('tipos de log: nunca D-N para eventos', () => {
  it('não usa D7/D2/D1', () => {
    for (const k of Object.values(EVENT_LOG_KIND)) expect(['D7', 'D2', 'D1']).not.toContain(k);
  });
});

describe('atribuição manual e aprovação (itens 1 e 2)', () => {
  it('notifica uma única vez com link de confirmação, mesmo chamado duas vezes', async () => {
    h.prisma.assignment.findUnique.mockResolvedValue(assignment());
    await notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' });
    const second = await notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(second?.duplicate).toBe(true);
    // o token (que revoga o anterior) só é emitido quando o envio é de fato feito
    expect(h.createToken).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].actionUrl).toContain('/confirmar/tok-confirmacao');
  });

  it('não notifica PENDING_APPROVAL nem usuário inativo', async () => {
    h.prisma.assignment.findUnique.mockResolvedValueOnce(assignment({ status: 'PENDING_APPROVAL' }));
    await notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' });
    h.prisma.assignment.findUnique.mockResolvedValueOnce(assignment({ user: baseUser('u1', { status: 'INACTIVE' }) }));
    await notifyAssignmentScheduled({ assignmentId: 'a2', actorId: 'g1', reason: 'ASSIGNED' });
    expect(send).not.toHaveBeenCalled();
  });

  it('respeita opt-out de e-mail (nenhum canal disponível, sem exceção)', async () => {
    h.prisma.assignment.findUnique.mockResolvedValue(assignment({ user: baseUser('u1', { optOutEmail: true }) }));
    const r = await notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' });
    expect(send).not.toHaveBeenCalled();
    expect(r?.success).toBe(false);
  });

  it('falha/exceção do canal não lança e libera a reserva para nova tentativa', async () => {
    h.prisma.assignment.findUnique.mockResolvedValue(assignment());
    send.mockRejectedValueOnce(new Error('rede'));
    await expect(
      notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' })
    ).resolves.toBeNull();
    const retry = await notifyAssignmentScheduled({ assignmentId: 'a1', actorId: 'g1', reason: 'ASSIGNED' });
    expect(retry?.success).toBe(true);
  });

  it('aprovação em lote notifica cada voluntário uma vez', async () => {
    h.prisma.assignment.findUnique.mockImplementation(async ({ where }: any) =>
      assignment({ id: where.id, approvedAt: new Date(1000), user: baseUser(`u-${where.id}`) })
    );
    await notifyAssignmentsApproved({ assignmentIds: ['a1', 'a2'], actorId: 'g1' });
    await notifyAssignmentsApproved({ assignmentIds: ['a1', 'a2'], actorId: 'g1' });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('avisos à liderança (item 4)', () => {
  it('um aviso por gestor, idempotente, mesmo com gestor em dois departamentos', async () => {
    const mgr = baseUser('m1');
    h.prisma.departmentMember.findMany.mockResolvedValue([
      { userId: 'm1', user: mgr, department: { id: 'd1', name: 'Mídia' } },
      { userId: 'm1', user: mgr, department: { id: 'd2', name: 'Louvor' } },
    ]);
    const p = { recurrenceGroupId: 'g', title: 'Culto', departmentIds: ['d1', 'd2'], createdCount: 4 };
    await notifyLeadersRecurringPrograms(p);
    await notifyLeadersRecurringPrograms(p);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

const swapBase = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  assignmentId: 'a1',
  requesterId: 'r1',
  targetUserId: null,
  status: 'PENDING_TARGET',
  requester: baseUser('r1'),
  targetUser: null,
  assignment: { slot },
  ...over,
});
const member = (id: string, over: Record<string, unknown> = {}) => ({
  userId: id,
  user: {
    ...baseUser(id),
    memberships: [{ departmentId: 'd1', functions: [] }],
    availabilities: [],
    assignments: [],
    ...over,
  },
});

describe('trocas (item 3)', () => {
  it('pedido aberto avisa só colegas elegíveis, uma vez cada, com teto', async () => {
    h.prisma.swapRequest.findUnique.mockResolvedValue(swapBase());
    const many = Array.from({ length: MAX_OPEN_SWAP_RECIPIENTS + 5 }, (_, i) => member(`c${i}`));
    const conflicted = member('conf', {
      assignments: [{ id: 'x', slotId: 'sx', status: 'CONFIRMED', slot: { ...slot, id: 'sx', program: { title: 'Outro' }, department: { name: 'Louvor' } } }],
    });
    h.prisma.departmentMember.findMany.mockResolvedValue([conflicted, ...many]);
    await notifySwapOpenRequest({ swapRequestId: 'w1' });
    expect(send).toHaveBeenCalledTimes(MAX_OPEN_SWAP_RECIPIENTS);
    const to = send.mock.calls.map((c) => c[0].userId);
    expect(to).not.toContain('conf');
    // repetir não reenvia
    await notifySwapOpenRequest({ swapRequestId: 'w1' });
    expect(send).toHaveBeenCalledTimes(MAX_OPEN_SWAP_RECIPIENTS);
  });

  it('os links das notificações de troca ao voluntário apontam para a aba Trocas de Minha escala', async () => {
    h.prisma.swapRequest.findUnique.mockResolvedValue(swapBase());
    h.prisma.departmentMember.findMany.mockResolvedValue([member('c1')]);
    await notifySwapOpenRequest({ swapRequestId: 'w9' });
    const aoColega = JSON.stringify(send.mock.calls[0]);
    expect(aoColega).toContain('/minha-escala?aba=trocas');
    expect(aoColega).not.toMatch(/\/trocas(?!\w)/);
  });

  it('aceite avisa solicitante e gestores; recusa avisa só o solicitante', async () => {
    const target = baseUser('t1');
    h.prisma.swapRequest.findUnique.mockResolvedValue(
      swapBase({ status: 'PENDING_MANAGER', targetUserId: 't1', targetUser: target })
    );
    h.prisma.departmentMember.findMany.mockResolvedValue([{ userId: 'g1', user: baseUser('g1') }]);
    await notifySwapResponded({ swapRequestId: 'w1', action: 'ACCEPT' });
    expect(send.mock.calls.map((c) => c[0].userId).sort()).toEqual(['g1', 'r1']);
    // O gestor recebe o link direto da aba Trocas da Central de Aprovações
    const aoGestor = send.mock.calls.find((c) => c[0].userId === 'g1');
    expect(JSON.stringify(aoGestor)).toContain('/aprovacoes?aba=trocas');
    // O solicitante vai direto para "Minhas Solicitações" na aba Trocas de Minha escala
    const aoSolicitante = send.mock.calls.find((c) => c[0].userId === 'r1');
    expect(JSON.stringify(aoSolicitante)).toContain('/minha-escala?aba=trocas&sub=solicitadas');

    send.mockClear();
    h.prisma.swapRequest.findUnique.mockResolvedValue(
      swapBase({ id: 'w2', status: 'REJECTED', targetUserId: 't1', targetUser: target })
    );
    await notifySwapResponded({ swapRequestId: 'w2', action: 'REJECT' });
    expect(send.mock.calls.map((c) => c[0].userId)).toEqual(['r1']);
  });

  it('rejeição pelo gestor avisa solicitante e alvo sem expor notas', async () => {
    h.prisma.swapRequest.findUnique.mockResolvedValue(
      swapBase({ status: 'REJECTED', targetUserId: 't1', targetUser: baseUser('t1'), managerNotes: 'segredo-interno' })
    );
    await notifySwapRejectedByManager({ swapRequestId: 'w1' });
    await notifySwapRejectedByManager({ swapRequestId: 'w1' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(send.mock.calls)).not.toContain('segredo-interno');
  });

  it('cancelamento avisa o alvo só se houver; opt-out respeitado; falha não lança', async () => {
    h.prisma.swapRequest.findUnique.mockResolvedValueOnce(swapBase({ status: 'CANCELLED' }));
    await notifySwapCancelled({ swapRequestId: 'w1' });
    expect(send).not.toHaveBeenCalled();

    h.prisma.swapRequest.findUnique.mockResolvedValue(
      swapBase({ status: 'CANCELLED', targetUserId: 't1', targetUser: baseUser('t1', { optOutEmail: true }) })
    );
    await notifySwapCancelled({ swapRequestId: 'w1' });
    expect(send).not.toHaveBeenCalled();

    h.prisma.swapRequest.findUnique.mockRejectedValue(new Error('db fora'));
    await expect(notifySwapCancelled({ swapRequestId: 'w1' })).resolves.toBeUndefined();
  });
});

describe('conta: redefinição e convite (item 6)', () => {
  it('envia o link só por e-mail e não registra o token em log', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    h.prisma.user.findUnique.mockResolvedValue(baseUser('u1', { preferredChannel: 'WHATSAPP', optOutWhatsapp: false }));
    await notifyPasswordReset({ email: 'u1@example.com', rawToken: 'tok-reset-secreto' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].actionUrl).toContain('/redefinir-senha?token=tok-reset-secreto');
    for (const spy of [info, log, console.error as any, console.warn as any]) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain('tok-reset-secreto');
    }
  });

  it('usuário inexistente/inativo e opt-out não enviam nem lançam', async () => {
    h.prisma.user.findUnique.mockResolvedValueOnce(null);
    await notifyPasswordReset({ email: 'x@example.com', rawToken: 't' });
    h.prisma.user.findUnique.mockResolvedValueOnce(baseUser('u1', { optOutEmail: true }));
    await notifyPasswordReset({ email: 'u1@example.com', rawToken: 't' });
    expect(send).not.toHaveBeenCalled();
  });

  it('convite sai uma única vez e reutiliza o token de reset', async () => {
    h.prisma.user.findUnique.mockResolvedValue(baseUser('u1'));
    await notifyMemberInvite({ email: 'u1@example.com' });
    await notifyMemberInvite({ email: 'u1@example.com' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(h.resetToken).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].actionUrl).toContain('/redefinir-senha?token=tok-reset-secreto');
  });

  it('convite a usuário PENDING não é enviado', async () => {
    h.prisma.user.findUnique.mockResolvedValue(baseUser('u1', { status: 'PENDING' }));
    await notifyMemberInvite({ email: 'u1@example.com' });
    expect(send).not.toHaveBeenCalled();
  });
});

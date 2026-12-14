import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * S7: declineWithAutoSubstitution exige actorId (tipo e runtime) e nega, com auditoria que
 * sobrevive ao rollback, a desmarcação de escala alheia (IDOR). Prisma simulado, sem banco.
 */
const state = vi.hoisted(() => ({
  assignment: null as Record<string, unknown> | null,
  persistedAudits: [] as Record<string, unknown>[],
  txWrites: [] as string[],
}));

vi.mock('../src/client.js', () => {
  const makeTx = (pending: Record<string, unknown>[]) => ({
    assignment: {
      findUnique: vi.fn(async () => state.assignment),
      update: vi.fn(async (args: { data: Record<string, unknown> }) => {
        state.txWrites.push('assignment.update');
        return { ...(state.assignment as object), ...args.data };
      }),
      updateMany: vi.fn(async (args: { data: Record<string, unknown> }) => {
        state.txWrites.push('assignment.updateMany');
        state.assignment = { ...(state.assignment as object), ...args.data };
        return { count: 1 };
      }),
      findUniqueOrThrow: vi.fn(async () => state.assignment),
    },
    featureFlag: { findUnique: vi.fn(async () => null) },
    auditLog: {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => {
        pending.push(args.data);
        return args.data;
      }),
    },
  });
  return {
    prisma: {
      // Simula o rollback: auditorias criadas dentro da transação só persistem se ela concluir.
      $transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => {
        const pending: Record<string, unknown>[] = [];
        const result = await fn(makeTx(pending));
        state.persistedAudits.push(...pending);
        return result;
      }),
      auditLog: {
        create: vi.fn(async (args: { data: Record<string, unknown> }) => {
          state.persistedAudits.push(args.data);
          return args.data;
        }),
      },
    },
  };
});

import { declineWithAutoSubstitution } from '../src/transactions.js';

const assignmentDoDono = {
  id: 'asg-1',
  userId: 'dono',
  slotId: 'slot-1',
  status: 'CONFIRMED',
  user: { id: 'dono', name: 'Dono' },
  slot: {
    id: 'slot-1',
    program: { title: 'Culto' },
    department: { churchId: 'igreja-1' },
    function: null,
  },
};

describe('declineWithAutoSubstitution: actorId obrigatório e anti-IDOR', () => {
  beforeEach(() => {
    state.assignment = assignmentDoDono;
    state.persistedAudits = [];
    state.txWrites = [];
  });

  it('falha fechado sem actorId (ausente, vazio ou só espaços), sem tocar no banco', async () => {
    await expect(
      declineWithAutoSubstitution({ assignmentId: 'asg-1' } as never)
    ).rejects.toThrow(/actorId/);
    await expect(
      declineWithAutoSubstitution({ assignmentId: 'asg-1', actorId: '' })
    ).rejects.toThrow(/actorId/);
    await expect(
      declineWithAutoSubstitution({ assignmentId: 'asg-1', actorId: '   ' })
    ).rejects.toThrow(/actorId/);
    expect(state.txWrites).toEqual([]);
  });

  it('nega desmarcar escala alheia, não altera a escala e persiste a auditoria DENIED', async () => {
    await expect(
      declineWithAutoSubstitution({ assignmentId: 'asg-1', actorId: 'intruso', ip: '1.2.3.4' })
    ).rejects.toThrow(/negada/i);

    expect(state.txWrites).toEqual([]);
    expect(state.persistedAudits).toHaveLength(1);
    expect(state.persistedAudits[0]).toMatchObject({
      actorId: 'intruso',
      action: 'ASSIGNMENT_DECLINE_DENIED',
      targetType: 'Assignment',
      targetId: 'asg-1',
      result: 'DENIED',
      churchId: 'igreja-1',
    });
  });

  it('o dono consegue desmarcar a própria escala (sem regressão)', async () => {
    const r = await declineWithAutoSubstitution({ assignmentId: 'asg-1', actorId: 'dono' });
    expect(r.declinedAssignment.status).toBe('DECLINED');
    expect(state.persistedAudits.map((a) => a.action)).toEqual(['ASSIGNMENT_DECLINED']);
  });
});

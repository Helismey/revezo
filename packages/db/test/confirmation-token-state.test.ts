import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * S12: o token de confirmação valida o estado do Assignment ao emitir, verificar e consumir,
 * e o consumo é atômico (UPDATE condicional em usedAt IS NULL). Prisma simulado.
 */
const { tx, prismaMock } = vi.hoisted(() => {
  const tx = {
    actionToken: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
    assignment: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    featureFlag: { findUnique: vi.fn() },
  };
  const prismaMock = {
    ...tx,
    churchSettings: { findFirst: vi.fn() },
    $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
  };
  return { tx, prismaMock };
});

vi.mock('../src/client.js', () => ({ prisma: prismaMock }));

import {
  createConfirmationTokenWithAudit,
  verifyConfirmationToken,
  consumeConfirmationTokenWithAudit,
} from '../src/transactions';

const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const slot = {
  id: 'slot-1',
  title: 'Som',
  startsAt: future,
  endsAt: new Date(future.getTime() + 3600_000),
  department: { name: 'Louvor' },
  function: { name: 'Baixo' },
  program: { title: 'Culto' },
};

function assignment(status: string) {
  return {
    id: 'as-1',
    userId: 'u-1',
    slotId: 'slot-1',
    status,
    declinedReason: null,
    user: { id: 'u-1', name: 'Maria Silva', status: 'ACTIVE', phonePrimary: null },
    slot,
  };
}

const validToken = {
  id: 'tk-1',
  userId: 'u-1',
  purpose: 'CONFIRM_ASSIGNMENT',
  refId: 'as-1',
  usedAt: null,
  expiresAt: future,
  user: { name: 'Maria Silva', status: 'ACTIVE' },
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(tx));
  prismaMock.churchSettings.findFirst.mockResolvedValue({ name: 'Igreja' });
  tx.actionToken.findUnique.mockResolvedValue(validToken);
  tx.actionToken.updateMany.mockResolvedValue({ count: 1 });
  tx.assignment.updateMany.mockResolvedValue({ count: 1 });
  tx.assignment.findUnique.mockResolvedValue(assignment('PENDING'));
  tx.assignment.findUniqueOrThrow.mockResolvedValue({ ...assignment('CONFIRMED'), id: 'as-1' });
  tx.featureFlag.findUnique.mockResolvedValue(null);
});

describe('emissão do token (S12)', () => {
  it.each(['PENDING_APPROVAL', 'DECLINED', 'SUBSTITUTED'])('recusa emitir para escala %s', async (status) => {
    prismaMock.assignment.findUnique.mockResolvedValue(assignment(status));
    await expect(
      createConfirmationTokenWithAudit({ assignmentId: 'as-1', actorId: 'sys', churchName: 'X' })
    ).rejects.toThrow(/confirma/i);
    expect(tx.actionToken.create).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'CONFIRMED'])('emite para escala %s', async (status) => {
    prismaMock.assignment.findUnique.mockResolvedValue(assignment(status));
    const res = await createConfirmationTokenWithAudit({ assignmentId: 'as-1', actorId: 'sys', churchName: 'X' });
    expect(res.rawToken).toBeTruthy();
    expect(tx.actionToken.create).toHaveBeenCalled();
  });
});

describe('verificação do token (S12)', () => {
  it.each(['PENDING_APPROVAL', 'DECLINED', 'SUBSTITUTED'])('escala %s: link inválido', async (status) => {
    prismaMock.actionToken.findUnique.mockResolvedValue(validToken);
    prismaMock.assignment.findUnique.mockResolvedValue(assignment(status));
    const res = await verifyConfirmationToken('a'.repeat(43));
    expect(res.valid).toBe(false);
    expect(res.error).toBe('ASSIGNMENT_NOT_AVAILABLE');
  });

  it('escala PENDING: link válido', async () => {
    prismaMock.actionToken.findUnique.mockResolvedValue(validToken);
    prismaMock.assignment.findUnique.mockResolvedValue(assignment('PENDING'));
    expect((await verifyConfirmationToken('a'.repeat(43))).valid).toBe(true);
  });
});

describe('consumo do token (S12)', () => {
  it.each(['PENDING_APPROVAL', 'DECLINED', 'SUBSTITUTED'])(
    'escala %s: CONFIRM não ressuscita nem contorna aprovação',
    async (status) => {
      tx.assignment.findUnique.mockResolvedValue(assignment(status));
      await expect(
        consumeConfirmationTokenWithAudit({ rawToken: 'a'.repeat(43), action: 'CONFIRM' })
      ).rejects.toThrow(/não pode mais ser confirmada|não está disponível|aprovação/i);
      expect(tx.assignment.update).not.toHaveBeenCalled();
      expect(tx.assignment.updateMany).not.toHaveBeenCalled();
    }
  );

  it('consumo concorrente: segundo consumidor perde a corrida e nada é alterado', async () => {
    tx.actionToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      consumeConfirmationTokenWithAudit({ rawToken: 'a'.repeat(43), action: 'CONFIRM' })
    ).rejects.toThrow(/já foi utilizado/i);
    expect(tx.assignment.update).not.toHaveBeenCalled();
  });

  it('o consumo usa UPDATE condicional em usedAt nulo (atômico)', async () => {
    await consumeConfirmationTokenWithAudit({ rawToken: 'a'.repeat(43), action: 'CONFIRM' });
    const call = tx.actionToken.updateMany.mock.calls[0][0];
    expect(call.where.usedAt).toBeNull();
    expect(call.where.id).toBe('tk-1');
    expect(tx.actionToken.update).not.toHaveBeenCalled();
  });

  it('escala PENDING: CONFIRM funciona', async () => {
    const res = await consumeConfirmationTokenWithAudit({ rawToken: 'a'.repeat(43), action: 'CONFIRM' });
    expect(res.success).toBe(true);
  });
});

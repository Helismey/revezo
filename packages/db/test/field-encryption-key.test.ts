import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Regressão Q-18/M-04: em produção, sem FIELD_ENCRYPTION_KEY válida, nenhum campo
// sensível pode ser gravado em texto claro (fail closed). Prisma é simulado.
const tx = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    findFirst: vi.fn(),
  },
  auditLog: { create: vi.fn() },
  department: { findMany: vi.fn().mockResolvedValue([]) },
  departmentFunction: { findMany: vi.fn().mockResolvedValue([]) },
}));

vi.mock('../src/client.js', () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    user: tx.user,
  },
}));

import {
  createMemberWithAudit,
  updateUserProfileWithAudit,
  adminUpdateMemberWithAudit,
  batchImportMembersWithAudit,
} from '../src/transactions.js';

const VALID_KEY = 'c'.repeat(64);

describe('FIELD_ENCRYPTION_KEY obrigatória em produção (transactions.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.user.findUnique.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({ id: 'u1' });
    tx.user.update.mockResolvedValue({ id: 'u1' });
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FIELD_ENCRYPTION_KEY', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('createMemberWithAudit: menor sem chave em produção não grava telefone do responsável em claro', async () => {
    await expect(
      createMemberWithAudit({
        name: 'Menor',
        email: 'menor@example.com',
        isMinor: true,
        guardianName: 'Resp',
        guardianPhone: '11988887777',
      })
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('createMemberWithAudit: chave inválida em produção também falha', async () => {
    vi.stubEnv('FIELD_ENCRYPTION_KEY', 'curta');
    await expect(
      createMemberWithAudit({
        name: 'Menor',
        email: 'menor@example.com',
        isMinor: true,
        guardianName: 'Resp',
        guardianPhone: '11988887777',
      })
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('updateUserProfileWithAudit: observações/endereço/contato sem chave não são gravados', async () => {
    tx.user.findUnique.mockResolvedValue({ id: 'u1', status: 'ACTIVE' });
    await expect(
      updateUserProfileWithAudit({
        userId: 'u1',
        data: { notes: 'alergia a amendoim' },
      } as never)
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    await expect(
      updateUserProfileWithAudit({
        userId: 'u1',
        data: { address: { street: 'Rua A' } },
      } as never)
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    await expect(
      updateUserProfileWithAudit({
        userId: 'u1',
        data: { emergencyContact: { name: 'Ana', relationship: 'Mãe', phone: '11999999999' } },
      } as never)
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('adminUpdateMemberWithAudit: observações sem chave não são gravadas', async () => {
    tx.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@a.com', globalRole: 'USER', churchId: null, memberships: [] });
    await expect(
      adminUpdateMemberWithAudit({
        userId: 'u1',
        actorId: 'adm',
        actorRole: 'ADMIN',
        notes: 'nota sensível',
      } as never)
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('batchImportMembersWithAudit: linha de menor sem chave não grava telefone em claro', async () => {
    const result = await batchImportMembersWithAudit({
      rows: [{ name: 'Menor', email: 'm@example.com', isMinor: true, guardianName: 'R', guardianPhone: '11977776666' }],
    } as never).catch((e: Error) => e);
    // Falha fechada: erro lançado ou linha rejeitada; jamais create com telefone em claro.
    for (const call of tx.user.create.mock.calls) {
      expect(JSON.stringify(call[0])).not.toContain('11977776666');
    }
    if (!(result instanceof Error)) {
      expect(result.created).toBe(0);
    }
  });

  it('com chave válida em produção grava cifrado (v1:...) e nunca em claro', async () => {
    vi.stubEnv('FIELD_ENCRYPTION_KEY', VALID_KEY);
    await createMemberWithAudit({
      name: 'Menor',
      email: 'menor@example.com',
      isMinor: true,
      guardianName: 'Resp',
      guardianPhone: '11988887777',
    });
    const data = tx.user.create.mock.calls[0]![0].data;
    expect(data.guardianPhone).toMatch(/^v1:/);
    expect(data.guardianPhone).not.toContain('11988887777');
  });

  it('fora de produção sem chave mantém o comportamento utilizável (texto claro explícito)', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    await createMemberWithAudit({
      name: 'Menor',
      email: 'menor@example.com',
      isMinor: true,
      guardianName: 'Resp',
      guardianPhone: '11988887777',
    });
    expect(tx.user.create.mock.calls[0]![0].data.guardianPhone).toBe('11988887777');
  });
});

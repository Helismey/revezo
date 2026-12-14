import { describe, expect, it, vi } from 'vitest';
import { removeDepartmentMemberInternal } from '../src/transactions';

/**
 * Remover um GESTOR de departamento exige nível Ancião ou superior. A defesa em profundidade da
 * transação decide pelo `actorRole`; este arquivo prova o contrato sem banco, com um `tx` simulado.
 */
function fakeTx(memberRole: 'MANAGER' | 'MEMBER') {
  const tx = {
    departmentMember: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'dm-1',
        role: memberRole,
        userId: 'alvo',
        departmentId: 'dept-1',
        department: { id: 'dept-1', name: 'Louvor', churchId: 'igreja-1' },
        user: { id: 'alvo', name: 'Alvo' },
      }),
      delete: vi.fn().mockResolvedValue({}),
    },
    memberFunction: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    assignment: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return tx;
}

const params = { departmentId: 'dept-1', userId: 'alvo', actorId: 'ator' };
const run = (tx: ReturnType<typeof fakeTx>, extra: Record<string, unknown>) =>
  removeDepartmentMemberInternal(tx as never, { ...params, ...extra } as never);

describe('removeDepartmentMemberInternal: remoção de gestor e actorRole', () => {
  it.each(['ADMIN_MASTER', 'PASTOR', 'ELDER'] as const)('%s pode remover um gestor', async (actorRole) => {
    const tx = fakeTx('MANAGER');
    await expect(run(tx, { actorRole })).resolves.toBeDefined();
    expect(tx.departmentMember.delete).toHaveBeenCalledTimes(1);
  });

  it('USER (um gestor) NÃO pode remover outro gestor e nada é apagado', async () => {
    const tx = fakeTx('MANAGER');
    await expect(run(tx, { actorRole: 'USER' })).rejects.toThrow(/Operação negada/);
    expect(tx.departmentMember.delete).not.toHaveBeenCalled();
    expect(tx.memberFunction.deleteMany).not.toHaveBeenCalled();
  });

  it('USER pode remover um membro comum (a regra vale só para gestores)', async () => {
    const tx = fakeTx('MEMBER');
    await expect(run(tx, { actorRole: 'USER' })).resolves.toBeDefined();
    expect(tx.departmentMember.delete).toHaveBeenCalledTimes(1);
  });

  // M7: `actorRole` é obrigatório (falha fechado). Omitir o papel nunca remove ninguém, gestor ou não.
  it('actorRole OMITIDO não pode remover um gestor (falha fechado)', async () => {
    const tx = fakeTx('MANAGER');
    await expect(run(tx, {})).rejects.toThrow(/actorRole é obrigatório/);
    expect(tx.departmentMember.delete).not.toHaveBeenCalled();
  });

  it('actorRole OMITIDO também não remove um membro comum', async () => {
    const tx = fakeTx('MEMBER');
    await expect(run(tx, {})).rejects.toThrow(/actorRole é obrigatório/);
    expect(tx.departmentMember.delete).not.toHaveBeenCalled();
  });
});

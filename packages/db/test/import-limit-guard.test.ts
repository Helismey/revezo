import { describe, expect, it } from 'vitest';
import { batchImportMembersWithAudit } from '../src/transactions';

describe('batchImportMembersWithAudit — guarda defensiva (Q-16/M-03)', () => {
  it('recusa mais de 1000 linhas antes de abrir transação', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      name: `Membro Numero ${i}`,
      email: `membro${i}@exemplo.org`,
    }));
    await expect(batchImportMembersWithAudit({ rows })).rejects.toThrow(/1000/);
  });
});

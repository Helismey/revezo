import { describe, expect, it } from 'vitest';
import { confirmImportMembersSchema, MAX_IMPORT_ROWS } from '@revezo/contracts';

function makeRows(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    name: `Membro Numero ${i}`,
    email: `membro${i}@exemplo.org`,
  }));
}

describe('confirmImportMembersSchema — teto de linhas (Q-16/M-03)', () => {
  it('o teto compartilhado é 1000', () => {
    expect(MAX_IMPORT_ROWS).toBe(1000);
  });

  it('aceita exatamente 1000 linhas', () => {
    const r = confirmImportMembersSchema.safeParse({ rows: makeRows(1000) });
    expect(r.success).toBe(true);
  });

  it('rejeita 1001 linhas com mensagem em pt-BR sem exclamação', () => {
    const r = confirmImportMembersSchema.safeParse({ rows: makeRows(1001) });
    expect(r.success).toBe(false);
    if (!r.success) {
      const msg = r.error.issues[0]?.message ?? '';
      expect(msg).toContain('1000');
      expect(msg).not.toContain('!');
    }
  });
});

import { describe, expect, it } from 'vitest';
import { readConnectionLimit } from '../src/client';

describe('readConnectionLimit', () => {
  it('lê connection_limit da URL do pooler', () => {
    expect(
      readConnectionLimit('postgres://u:p@host:6543/db?pgbouncer=true&connection_limit=1'),
    ).toBe(1);
    expect(readConnectionLimit('postgres://u:p@host:5432/db?connection_limit=5')).toBe(5);
  });

  it('usa o padrão do driver quando o parâmetro falta ou é inválido', () => {
    expect(readConnectionLimit(undefined)).toBeUndefined();
    expect(readConnectionLimit('postgres://u:p@host:5432/db')).toBeUndefined();
    expect(readConnectionLimit('postgres://u:p@host:5432/db?connection_limit=0')).toBeUndefined();
    expect(readConnectionLimit('postgres://u:p@host:5432/db?connection_limit=abc')).toBeUndefined();
    expect(readConnectionLimit('não é uma url')).toBeUndefined();
  });
});

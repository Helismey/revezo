import { describe, it, expect, vi } from 'vitest';
import {
  decryptOptionalString,
  encryptField,
  getLegacyKeyReadCount,
  resetLegacyKeyReadCount,
} from '../src/crypto/aes.js';

describe('contador de leituras pelo fallback legado (critério de remoção do AUTH_SECRET)', () => {
  const CURRENT = 'a'.repeat(64);
  const LEGACY = 'legacy-secret-with-at-least-32-bytes!!';

  it('conta somente leituras decifradas por chave que não é a principal, sem registrar dados', () => {
    resetLegacyKeyReadCount();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const viaCurrent = encryptField('segredo-atual', CURRENT);
    const viaLegacy = encryptField('segredo-legado', LEGACY);

    expect(decryptOptionalString(viaCurrent, [CURRENT, LEGACY])).toBe('segredo-atual');
    expect(getLegacyKeyReadCount()).toBe(0);

    expect(decryptOptionalString(viaLegacy, [CURRENT, LEGACY])).toBe('segredo-legado');
    expect(decryptOptionalString(viaLegacy, [CURRENT, LEGACY])).toBe('segredo-legado');
    expect(getLegacyKeyReadCount()).toBe(2);

    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('LEGACY_FIELD_KEY_READ');
    expect(logged).not.toContain('segredo-legado');
    expect(logged).not.toContain(LEGACY);
    warn.mockRestore();
    resetLegacyKeyReadCount();
  });

  it('chave única (sem lista) nunca conta como legada', () => {
    resetLegacyKeyReadCount();
    const enc = encryptField('x', CURRENT);
    expect(decryptOptionalString(enc, CURRENT)).toBe('x');
    expect(getLegacyKeyReadCount()).toBe(0);
  });
});

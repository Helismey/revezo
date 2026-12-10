import { describe, it, expect } from 'vitest';
import {
  getFieldEncryptionKey,
  getFieldDecryptionKeys,
  isValidFieldEncryptionKey,
  encryptField,
  encryptOptionalString,
  decryptOptionalString,
  decryptSensitiveJson,
  encryptSensitiveJson,
  decryptEmergencyContact,
  encryptEmergencyContact,
} from '../src/index.js';

const HEX_KEY = 'a'.repeat(64);
const LEGACY = 'segredo-legado-de-sessao-com-32-caracteres!!';

describe('Q-18/M-04 — FIELD_ENCRYPTION_KEY obrigatória em produção (fail closed)', () => {
  describe('isValidFieldEncryptionKey', () => {
    it('aceita 64 hex e strings com >= 32 bytes; rejeita curtas e vazias', () => {
      expect(isValidFieldEncryptionKey(HEX_KEY)).toBe(true);
      expect(isValidFieldEncryptionKey('x'.repeat(32))).toBe(true);
      expect(isValidFieldEncryptionKey('x'.repeat(31))).toBe(false);
      expect(isValidFieldEncryptionKey('')).toBe(false);
      expect(isValidFieldEncryptionKey('   ')).toBe(false);
    });
  });

  describe('getFieldEncryptionKey (escrita)', () => {
    it('produção sem chave lança erro claro e nunca devolve null', () => {
      expect(() => getFieldEncryptionKey({ env: { NODE_ENV: 'production' } })).toThrow(/FIELD_ENCRYPTION_KEY/);
      expect(() =>
        getFieldEncryptionKey({ env: { NODE_ENV: 'production', FIELD_ENCRYPTION_KEY: '  ' } })
      ).toThrow(/FIELD_ENCRYPTION_KEY/);
    });

    it('produção NÃO usa AUTH_SECRET como substituto da chave de campos', () => {
      expect(() =>
        getFieldEncryptionKey({ env: { NODE_ENV: 'production', AUTH_SECRET: LEGACY } })
      ).toThrow(/FIELD_ENCRYPTION_KEY/);
    });

    it('produção com chave inválida (curta) lança erro', () => {
      expect(() =>
        getFieldEncryptionKey({ env: { NODE_ENV: 'production', FIELD_ENCRYPTION_KEY: 'curta' } })
      ).toThrow(/FIELD_ENCRYPTION_KEY/);
    });

    it('chave inválida definida também falha fora de produção', () => {
      expect(() =>
        getFieldEncryptionKey({ env: { NODE_ENV: 'test', FIELD_ENCRYPTION_KEY: 'curta' } })
      ).toThrow(/FIELD_ENCRYPTION_KEY/);
    });

    it('produção com chave válida devolve a chave', () => {
      expect(getFieldEncryptionKey({ env: { NODE_ENV: 'production', FIELD_ENCRYPTION_KEY: HEX_KEY } })).toBe(HEX_KEY);
    });

    it('fora de produção sem chave: null explícito, ou o fallback informado', () => {
      expect(getFieldEncryptionKey({ env: { NODE_ENV: 'development' } })).toBeNull();
      expect(getFieldEncryptionKey({ env: { NODE_ENV: 'test' } })).toBeNull();
      expect(getFieldEncryptionKey({ env: { NODE_ENV: 'test' }, nonProductionFallback: LEGACY })).toBe(LEGACY);
    });

    it('o fallback de não-produção é ignorado em produção', () => {
      expect(() =>
        getFieldEncryptionKey({ env: { NODE_ENV: 'production' }, nonProductionFallback: LEGACY })
      ).toThrow(/FIELD_ENCRYPTION_KEY/);
    });
  });

  describe('getFieldDecryptionKeys (leitura, compatível com dados legados)', () => {
    it('produção sem chave principal lança erro', () => {
      expect(() => getFieldDecryptionKeys({ env: { NODE_ENV: 'production', AUTH_SECRET: LEGACY } })).toThrow(
        /FIELD_ENCRYPTION_KEY/
      );
    });

    it('chave principal vem primeiro; AUTH_SECRET legado vem depois, sem duplicar', () => {
      expect(
        getFieldDecryptionKeys({ env: { NODE_ENV: 'production', FIELD_ENCRYPTION_KEY: HEX_KEY, AUTH_SECRET: LEGACY } })
      ).toEqual([HEX_KEY, LEGACY]);
      expect(
        getFieldDecryptionKeys({ env: { NODE_ENV: 'test', FIELD_ENCRYPTION_KEY: LEGACY, AUTH_SECRET: LEGACY } })
      ).toEqual([LEGACY]);
    });

    it('fora de produção sem chave principal usa só o legado (ou lista vazia)', () => {
      expect(getFieldDecryptionKeys({ env: { NODE_ENV: 'test', AUTH_SECRET: LEGACY } })).toEqual([LEGACY]);
      expect(getFieldDecryptionKeys({ env: { NODE_ENV: 'test' } })).toEqual([]);
    });
  });

  describe('decifragem com várias chaves (migração sem perder dados já gravados)', () => {
    it('decifra dado cifrado com a chave legada quando a principal falha', () => {
      const keys = [HEX_KEY, LEGACY];
      const legacyNotes = encryptOptionalString('obs antiga', LEGACY)!;
      expect(decryptOptionalString(legacyNotes, keys)).toBe('obs antiga');

      const newNotes = encryptOptionalString('obs nova', HEX_KEY)!;
      expect(decryptOptionalString(newNotes, keys)).toBe('obs nova');

      const legacyAddr = encryptSensitiveJson({ street: 'Rua A' }, LEGACY);
      expect(decryptSensitiveJson(legacyAddr, keys)).toEqual({ street: 'Rua A' });

      const legacyContact = encryptEmergencyContact({ name: 'Ana', relationship: 'Mãe', phone: '11999999999' }, LEGACY);
      expect(decryptEmergencyContact(legacyContact, keys)?.phone).toBe('11999999999');
    });

    it('chave única (string) continua funcionando como antes', () => {
      const enc = encryptField('x', HEX_KEY);
      expect(decryptOptionalString(enc, HEX_KEY)).toBe('x');
    });

    it('nenhuma chave serve: não vaza o texto cifrado como se fosse claro nas observações', () => {
      const enc = encryptOptionalString('segredo', LEGACY)!;
      expect(decryptOptionalString(enc, ['b'.repeat(64)])).toBeNull();
    });
  });
});

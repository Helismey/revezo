import { describe, it, expect } from 'vitest';
import {
  planUserFieldReencryption,
  encryptField,
  decryptField,
  isEncryptedPayload,
  type UserSensitiveFields,
} from '../src/index.js';

const NEW_KEY = 'a'.repeat(64);
const AUTH = 'auth-secret-legado-com-pelo-menos-32-caracteres';
const SESSION = 'session-secret-legado-com-32-caracteres-ok';
const OTHER = 'chave-desconhecida-com-pelo-menos-32-caracteres';
const keys = { current: NEW_KEY, legacy: [AUTH, SESSION] };

const empty: UserSensitiveFields = { address: null, emergencyContact: null, notes: null, guardianPhone: null };

function plainOf(payload: unknown, key: string): string {
  expect(isEncryptedPayload(payload)).toBe(true);
  return decryptField(payload as string, key);
}

describe('planUserFieldReencryption (Q-18: migração de dados legados)', () => {
  it('campos vazios: nada a gravar', () => {
    const r = planUserFieldReencryption(empty, keys);
    expect(r.update).toEqual({});
    expect(Object.values(r.status)).toEqual(['EMPTY', 'EMPTY', 'EMPTY', 'EMPTY']);
  });

  it('texto claro vira cifrado com a chave atual', () => {
    const r = planUserFieldReencryption(
      { ...empty, notes: 'alergia a amendoim', guardianPhone: '+5562999990000' },
      keys
    );
    expect(r.status.notes).toBe('ENCRYPT_PLAIN');
    expect(r.status.guardianPhone).toBe('ENCRYPT_PLAIN');
    expect(plainOf(r.update.notes, NEW_KEY)).toBe('alergia a amendoim');
    expect(plainOf(r.update.guardianPhone, NEW_KEY)).toBe('+5562999990000');
  });

  it('cifrado com AUTH_SECRET ou SESSION_SECRET é re-cifrado com a chave atual', () => {
    const r = planUserFieldReencryption(
      { ...empty, notes: encryptField('obs A', AUTH), guardianPhone: encryptField('+551', SESSION) },
      keys
    );
    expect(r.status.notes).toBe('REENCRYPT');
    expect(r.status.guardianPhone).toBe('REENCRYPT');
    expect(plainOf(r.update.notes, NEW_KEY)).toBe('obs A');
    expect(plainOf(r.update.guardianPhone, NEW_KEY)).toBe('+551');
  });

  it('já cifrado com a chave atual não é tocado (idempotente)', () => {
    const fields: UserSensitiveFields = {
      address: { encryptedPayload: encryptField(JSON.stringify({ rua: 'A' }), NEW_KEY) },
      emergencyContact: { name: 'Ana', relationship: 'Mãe', phoneEnc: encryptField('+55', NEW_KEY) },
      notes: encryptField('x', NEW_KEY),
      guardianPhone: encryptField('+55', NEW_KEY),
    };
    const first = planUserFieldReencryption(fields, keys);
    expect(first.update).toEqual({});
    expect(Object.values(first.status)).toEqual(['CURRENT', 'CURRENT', 'CURRENT', 'CURRENT']);
  });

  it('payload que nenhuma chave decifra é preservado e sinalizado', () => {
    const foreign = encryptField('segredo', OTHER);
    const r = planUserFieldReencryption(
      {
        address: { encryptedPayload: foreign },
        emergencyContact: { name: 'Ana', relationship: 'Mãe', phoneEnc: foreign },
        notes: foreign,
        guardianPhone: foreign,
      },
      keys
    );
    expect(r.update).toEqual({});
    expect(Object.values(r.status)).toEqual(['UNDECRYPTABLE', 'UNDECRYPTABLE', 'UNDECRYPTABLE', 'UNDECRYPTABLE']);
  });

  describe('endereço', () => {
    it('objeto em texto claro vira { encryptedPayload }', () => {
      const r = planUserFieldReencryption({ ...empty, address: { rua: 'Rua 1', cidade: 'Goiânia' } }, keys);
      expect(r.status.address).toBe('ENCRYPT_PLAIN');
      const next = r.update.address as { encryptedPayload: string };
      expect(Object.keys(next)).toEqual(['encryptedPayload']);
      expect(JSON.parse(plainOf(next.encryptedPayload, NEW_KEY))).toEqual({ rua: 'Rua 1', cidade: 'Goiânia' });
    });

    it('payload legado é re-cifrado preservando o conteúdo', () => {
      const legacyAddr = { encryptedPayload: encryptField(JSON.stringify({ rua: 'B' }), AUTH) };
      const r = planUserFieldReencryption({ ...empty, address: legacyAddr }, keys);
      expect(r.status.address).toBe('REENCRYPT');
      const next = r.update.address as { encryptedPayload: string };
      expect(JSON.parse(plainOf(next.encryptedPayload, NEW_KEY))).toEqual({ rua: 'B' });
    });

    it('campo solto em claro ao lado do payload é incorporado ao payload cifrado', () => {
      const mixed = { encryptedPayload: encryptField(JSON.stringify({ rua: 'C' }), NEW_KEY), cep: '74000000' };
      const r = planUserFieldReencryption({ ...empty, address: mixed }, keys);
      const next = r.update.address as Record<string, string>;
      expect(Object.keys(next)).toEqual(['encryptedPayload']);
      expect(JSON.parse(plainOf(next.encryptedPayload, NEW_KEY))).toEqual({ rua: 'C', cep: '74000000' });
    });

    it('objeto vazio conta como vazio', () => {
      expect(planUserFieldReencryption({ ...empty, address: {} }, keys).status.address).toBe('EMPTY');
    });
  });

  describe('contato de emergência', () => {
    it('phone em claro vira phoneEnc e o campo phone é removido', () => {
      const r = planUserFieldReencryption(
        { ...empty, emergencyContact: { name: 'Ana', relationship: 'Mãe', phone: '+5562988887777' } },
        keys
      );
      expect(r.status.emergencyContact).toBe('ENCRYPT_PLAIN');
      const next = r.update.emergencyContact as Record<string, string>;
      expect(next.phone).toBeUndefined();
      expect(next.name).toBe('Ana');
      expect(next.relationship).toBe('Mãe');
      expect(plainOf(next.phoneEnc, NEW_KEY)).toBe('+5562988887777');
    });

    it('phoneEnc legado é re-cifrado', () => {
      const r = planUserFieldReencryption(
        { ...empty, emergencyContact: { name: 'Ana', relationship: 'Mãe', phoneEnc: encryptField('+55', SESSION) } },
        keys
      );
      expect(r.status.emergencyContact).toBe('REENCRYPT');
      expect(plainOf((r.update.emergencyContact as Record<string, string>).phoneEnc, NEW_KEY)).toBe('+55');
    });

    it('phone legado já cifrado (formato antigo) migra para phoneEnc', () => {
      const r = planUserFieldReencryption(
        { ...empty, emergencyContact: { name: 'Ana', relationship: 'Mãe', phone: encryptField('+55', AUTH) } },
        keys
      );
      expect(r.status.emergencyContact).toBe('REENCRYPT');
      const next = r.update.emergencyContact as Record<string, string>;
      expect(next.phone).toBeUndefined();
      expect(plainOf(next.phoneEnc, NEW_KEY)).toBe('+55');
    });

    it('phoneEnc atual com phone em claro sobrando remove o claro', () => {
      const r = planUserFieldReencryption(
        {
          ...empty,
          emergencyContact: { name: 'Ana', relationship: 'Mãe', phoneEnc: encryptField('+55', NEW_KEY), phone: '+55' },
        },
        keys
      );
      expect(r.status.emergencyContact).toBe('ENCRYPT_PLAIN');
      const next = r.update.emergencyContact as Record<string, string>;
      expect(next.phone).toBeUndefined();
      expect(plainOf(next.phoneEnc, NEW_KEY)).toBe('+55');
    });

    it('contato só com nome não tem o que cifrar', () => {
      const r = planUserFieldReencryption(
        { ...empty, emergencyContact: { name: 'Ana', relationship: 'Mãe' } },
        keys
      );
      expect(r.status.emergencyContact).toBe('EMPTY');
      expect(r.update).toEqual({});
    });
  });

  it('um campo indecifrável não impede a migração dos demais', () => {
    const r = planUserFieldReencryption(
      { ...empty, notes: encryptField('x', OTHER), guardianPhone: 'texto claro' },
      keys
    );
    expect(r.status.notes).toBe('UNDECRYPTABLE');
    expect(r.update.notes).toBeUndefined();
    expect(plainOf(r.update.guardianPhone, NEW_KEY)).toBe('texto claro');
  });

  it('segunda passada sobre o resultado da primeira não altera nada', () => {
    const first = planUserFieldReencryption(
      {
        address: { rua: 'X' },
        emergencyContact: { name: 'Ana', relationship: 'Mãe', phone: '+55' },
        notes: encryptField('n', AUTH),
        guardianPhone: 'g',
      },
      keys
    );
    const second = planUserFieldReencryption({ ...empty, ...first.update } as UserSensitiveFields, keys);
    expect(second.update).toEqual({});
  });
});

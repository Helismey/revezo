import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const { userFindUnique, userCreate, churchFindFirst, auditCreate } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  churchFindFirst: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));

vi.mock('@revezo/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@revezo/db')>();
  return {
    ...original,
    prisma: {
      user: { findUnique: userFindUnique, create: userCreate },
      church: { findFirst: churchFindFirst },
      auditLog: { create: auditCreate },
    },
  };
});

import { registerVolunteer } from '../src/lib/auth-service';
import { CURRENT_TERMS_VERSION } from '@revezo/contracts';
import { decryptField, decryptSensitiveJson, isEncryptedPayload } from '@revezo/domain';

const KEY = 'd'.repeat(64);

const base = {
  name: 'Maria da Silva',
  email: 'maria@example.com',
  password: 'SenhaMuitoForte#2026',
  phonePrimary: '+5562999990000',
  preferredChannel: 'WHATSAPP' as const,
  termsAccepted: true as const,
};

describe('registerVolunteer: nada sensível em claro (SEC-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('FIELD_ENCRYPTION_KEY', KEY);
    userFindUnique.mockResolvedValue(null);
    churchFindFirst.mockResolvedValue({ id: 'church-1' });
    userCreate.mockResolvedValue({ id: 'u1', name: base.name, email: base.email });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('cifra address, emergencyContact, notes e guardianPhone; sem texto claro no create', async () => {
    const res = await registerVolunteer(
      {
        ...base,
        address: { street: 'Rua das Flores', number: '10', city: 'Goiânia', state: 'GO', zipCode: '74000000' },
        emergencyContact: { name: 'João', relationship: 'Pai', phone: '+5562988887777' },
        notes: 'alergia a amendoim',
        isMinor: true,
        guardianName: 'Responsável Legal',
        guardianPhone: '+5562977776666',
      } as never,
      `ip-${Math.random()}`
    );
    expect(res.success).toBe(true);
    const data = userCreate.mock.calls[0]![0].data;

    expect(Object.keys(data.address)).toEqual(['encryptedPayload']);
    expect(decryptSensitiveJson<Record<string, string>>(data.address, KEY)?.street).toBe('Rua das Flores');
    expect(data.emergencyContact.phone).toBeUndefined();
    expect(isEncryptedPayload(data.emergencyContact.phoneEnc)).toBe(true);
    expect(isEncryptedPayload(data.notes)).toBe(true);
    expect(decryptField(data.notes, KEY)).toBe('alergia a amendoim');
    expect(isEncryptedPayload(data.guardianPhone)).toBe(true);
    expect(decryptField(data.guardianPhone, KEY)).toBe('+5562977776666');

    const serialized = JSON.stringify(data);
    for (const secret of ['Rua das Flores', '74000000', '+5562988887777', 'alergia a amendoim', '+5562977776666']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('persiste isMinor, guardianName, guardianConsentAt e a versão dos termos', async () => {
    await registerVolunteer(
      {
        ...base,
        isMinor: true,
        guardianName: 'Responsável Legal',
        guardianPhone: '+5562977776666',
      } as never,
      `ip-${Math.random()}`
    );
    const data = userCreate.mock.calls[0]![0].data;
    expect(data.isMinor).toBe(true);
    expect(data.guardianName).toBe('Responsável Legal');
    expect(data.guardianConsentAt).toBeInstanceOf(Date);
    expect(data.termsAcceptedAt).toBeInstanceOf(Date);
    expect(data.termsVersion).toBe(CURRENT_TERMS_VERSION);
  });

  it('adulto: não grava dados de responsável', async () => {
    await registerVolunteer(
      { ...base, guardianName: 'Ignorado', guardianPhone: '+5562977776666' } as never,
      `ip-${Math.random()}`
    );
    const data = userCreate.mock.calls[0]![0].data;
    expect(data.isMinor).toBe(false);
    expect(data.guardianName).toBeNull();
    expect(data.guardianPhone).toBeNull();
    expect(data.guardianConsentAt).toBeNull();
  });

  it('produção sem FIELD_ENCRYPTION_KEY falha fechado e não cria usuário', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FIELD_ENCRYPTION_KEY', '');
    await expect(
      registerVolunteer({ ...base, notes: 'x' } as never, `ip-${Math.random()}`)
    ).rejects.toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(userCreate).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
let sessionCookieValue: string | undefined;
let authorizationHeader: string | undefined;

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'revezo_sess' && sessionCookieValue ? { value: sessionCookieValue } : undefined,
    set: (_name: string, value: string) => {
      sessionCookieValue = value;
    },
    delete: () => {
      sessionCookieValue = undefined;
    },
  }),
  headers: async () => {
    const h = new Headers();
    if (authorizationHeader) h.set('authorization', authorizationHeader);
    return h;
  },
}));

vi.mock('@revezo/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@revezo/db')>();
  return { ...original, prisma: { user: { findUnique } } };
});

async function loadAuth() {
  vi.resetModules();
  return await import('../src/lib/auth-service');
}

const baseUser = {
  id: 'u-1',
  globalRole: 'USER' as const,
  status: 'ACTIVE' as const,
  name: 'Maria',
  email: 'maria@example.com',
};

// Aquecimento do import pesado de auth-service fora do orçamento de 5 s do 1º teste (ver session-password-change).
describe('getSession revalida o status da conta no banco (S8)', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await loadAuth();
  }, 120_000);

  beforeEach(() => {
    findUnique.mockReset();
    sessionCookieValue = undefined;
    authorizationHeader = undefined;
  });

  it('mantém a sessão de usuário ACTIVE', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser, passwordHash: 'h' });
    findUnique.mockResolvedValue({ passwordHash: 'h', status: 'ACTIVE' });
    expect((await auth.getSession())?.userId).toBe('u-1');
  });

  it.each(['INACTIVE', 'REJECTED', 'PENDING'] as const)(
    'derruba sessão web de usuário que passou a %s (cookie ainda diz ACTIVE)',
    async (status) => {
      const auth = await loadAuth();
      await auth.createSession({ ...baseUser, passwordHash: 'h' });
      findUnique.mockResolvedValue({ passwordHash: 'h', status });
      expect(await auth.getSession()).toBeNull();
    }
  );

  it('derruba sessão web legada (sem pwv) de usuário desativado', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser }); // sem passwordHash => sem pwv
    findUnique.mockResolvedValue({ passwordHash: 'x', status: 'INACTIVE' });
    expect(await auth.getSession()).toBeNull();
  });

  it('derruba Bearer token de usuário desativado e falha fechado sem usuário', async () => {
    const auth = await loadAuth();
    const token = await auth.createSession({ ...baseUser });
    sessionCookieValue = undefined;
    authorizationHeader = `Bearer ${token}`;
    findUnique.mockResolvedValue({ passwordHash: 'x', status: 'INACTIVE' });
    expect(await auth.getSession()).toBeNull();

    const auth2 = await loadAuth();
    findUnique.mockResolvedValue(null);
    expect(await auth2.getSession()).toBeNull();
  });

  it('Bearer de usuário ACTIVE continua válido', async () => {
    const auth = await loadAuth();
    const token = await auth.createSession({ ...baseUser });
    sessionCookieValue = undefined;
    authorizationHeader = `Bearer ${token}`;
    findUnique.mockResolvedValue({ passwordHash: 'x', status: 'ACTIVE' });
    expect((await auth.getSession())?.userId).toBe('u-1');
  });

  it('faz leitura leve (só passwordHash e status) e memoiza por requisição', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser, passwordHash: 'h' });
    findUnique.mockResolvedValue({ passwordHash: 'h', status: 'ACTIVE' });
    await auth.getSession();
    await auth.getSession();
    expect(findUnique.mock.calls[0][0].select).toEqual({ passwordHash: true, status: true });
  });
});

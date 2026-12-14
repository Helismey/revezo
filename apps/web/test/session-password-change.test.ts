import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
let sessionCookieValue: string | undefined;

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
  headers: async () => new Headers(),
}));

vi.mock('@revezo/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@revezo/db')>();
  return { ...original, prisma: { user: { findUnique } } };
});

// getSession é memorizado por requisição (React cache); em teste, cada caso importa um módulo novo.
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

// Causa da instabilidade: o primeiro import dinâmico de auth-service (grafo com Prisma/Argon) custa
// alguns segundos sob carga e estourava o testTimeout padrão de 5 s dentro do 1º teste. O aquecimento
// abaixo paga esse custo uma vez, fora do orçamento do teste (os imports seguintes usam o cache de transformação).
describe('sessão web invalidada após troca/reset de senha (SEC-07)', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await loadAuth();
  }, 120_000);

  beforeEach(() => {
    findUnique.mockReset();
    sessionCookieValue = undefined;
  });

  it('mantém a sessão enquanto a senha não mudou', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser, passwordHash: 'hash-antigo' });
    findUnique.mockResolvedValue({ passwordHash: 'hash-antigo', status: 'ACTIVE' });
    expect((await auth.getSession())?.userId).toBe('u-1');
  });

  it('derruba a sessão emitida antes da troca de senha', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser, passwordHash: 'hash-antigo' });
    findUnique.mockResolvedValue({ passwordHash: 'hash-novo', status: 'ACTIVE' });
    expect(await auth.getSession()).toBeNull();
  });

  it('falha fechado quando o usuário não existe mais ou o banco falha', async () => {
    const auth = await loadAuth();
    await auth.createSession({ ...baseUser, passwordHash: 'hash-antigo' });
    findUnique.mockResolvedValue(null);
    expect(await auth.getSession()).toBeNull();

    const auth2 = await loadAuth();
    await auth2.createSession({ ...baseUser, passwordHash: 'hash-antigo' });
    findUnique.mockRejectedValue(new Error('db indisponível'));
    expect(await auth2.getSession()).toBeNull();
  });

  it('não grava o hash da senha no cookie (apenas uma impressão digital)', async () => {
    const auth = await loadAuth();
    const token = await auth.createSession({ ...baseUser, passwordHash: 'hash-secreto-123' });
    const payload = Buffer.from(token.split('.')[0], 'base64url').toString('utf8');
    expect(payload).not.toContain('hash-secreto-123');
    expect(payload).toContain('"pwv"');
  });
});

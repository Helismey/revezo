import { describe, expect, it, vi, beforeEach } from 'vitest';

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

import { createSession, getCurrentUserContext } from '../src/lib/auth-service';

describe('getCurrentUserContext falha fechado (Q-13/M-05)', () => {
  beforeEach(async () => {
    findUnique.mockReset();
    sessionCookieValue = undefined;
    await createSession({
      id: 'pastor-1',
      globalRole: 'PASTOR',
      status: 'ACTIVE',
      name: 'Pastor',
      email: 'p@example.com',
    });
  });

  it('erro de banco NÃO devolve contexto privilegiado sem churchId (devolve null)', async () => {
    findUnique.mockRejectedValue(new Error('db indisponível'));
    expect(await getCurrentUserContext()).toBeNull();
  });

  it('usuário da sessão inexistente no banco NÃO devolve contexto (devolve null)', async () => {
    findUnique.mockResolvedValue(null);
    expect(await getCurrentUserContext()).toBeNull();
  });

  it('caminho feliz continua devolvendo o contexto vindo do banco', async () => {
    findUnique.mockResolvedValue({
      id: 'pastor-1',
      globalRole: 'PASTOR',
      status: 'ACTIVE',
      churchId: null,
      pastorChurches: [{ churchId: 'c-1' }],
      memberships: [],
    });
    const ctx = await getCurrentUserContext();
    expect(ctx?.pastorChurchIds).toEqual(['c-1']);
  });
});

import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';

const { userFindUnique, churchFindUnique, churchFindMany, pastorChurchFindMany } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  churchFindUnique: vi.fn(),
  churchFindMany: vi.fn(),
  pastorChurchFindMany: vi.fn(),
}));
let sessionCookieValue: string | undefined;
const cookieJar: Record<string, string> = {};

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === 'revezo_sess') return sessionCookieValue ? { value: sessionCookieValue } : undefined;
      return cookieJar[name] ? { value: cookieJar[name] } : undefined;
    },
    set: (name: string, value: string) => {
      if (name === 'revezo_sess') sessionCookieValue = value;
      else cookieJar[name] = value;
    },
    delete: () => {
      sessionCookieValue = undefined;
    },
  }),
  headers: async () => new Headers(),
}));

vi.mock('@revezo/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@revezo/db')>();
  return {
    ...original,
    prisma: {
      user: { findUnique: userFindUnique },
      church: { findUnique: churchFindUnique, findMany: churchFindMany, findFirst: vi.fn() },
      pastorChurch: { findMany: pastorChurchFindMany },
    },
  };
});

async function load() {
  vi.resetModules();
  return await import('../src/lib/auth-service');
}

function dbUser(globalRole: string, pastorChurches: { churchId: string }[]) {
  return { id: 'u-1', globalRole, status: 'ACTIVE', churchId: null, pastorChurches, memberships: [], passwordHash: 'h' };
}

async function loginAs(auth: Awaited<ReturnType<typeof load>>, role: 'PASTOR' | 'ADMIN_MASTER' | 'ELDER') {
  await auth.createSession({ id: 'u-1', globalRole: role, status: 'ACTIVE', name: 'X', email: 'x@y.com' });
}

// Aquecimento do import pesado de auth-service fora do orçamento de 5 s do 1º teste (ver session-password-change).
describe('switchActiveChurch falha fechado (S11)', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await load();
  }, 120_000);

  beforeEach(() => {
    vi.clearAllMocks();
    sessionCookieValue = undefined;
    for (const k of Object.keys(cookieJar)) delete cookieJar[k];
    churchFindUnique.mockResolvedValue({ id: 'ig-9', active: true });
    churchFindMany.mockResolvedValue([{ id: 'ig-9', name: 'Outra', slug: 'outra', active: true }]);
    pastorChurchFindMany.mockResolvedValue([]);
  });

  it('Pastor SEM vínculos em PastorChurch não consegue trocar para nenhuma igreja', async () => {
    const auth = await load();
    await loginAs(auth, 'PASTOR');
    userFindUnique.mockResolvedValue(dbUser('PASTOR', []));
    const res = await auth.switchActiveChurch('ig-9');
    expect(res.success).toBe(false);
    expect(cookieJar['active_church_id']).toBeUndefined();
  });

  it('Pastor só troca para igreja vinculada', async () => {
    const auth = await load();
    await loginAs(auth, 'PASTOR');
    userFindUnique.mockResolvedValue(dbUser('PASTOR', [{ churchId: 'ig-1' }]));
    expect((await auth.switchActiveChurch('ig-9')).success).toBe(false);
    churchFindUnique.mockResolvedValue({ id: 'ig-1', active: true });
    expect((await auth.switchActiveChurch('ig-1')).success).toBe(true);
    expect(cookieJar['active_church_id']).toBe('ig-1');
  });

  it('ADMIN_MASTER continua trocando para qualquer igreja ativa', async () => {
    const auth = await load();
    await loginAs(auth, 'ADMIN_MASTER');
    userFindUnique.mockResolvedValue(dbUser('ADMIN_MASTER', []));
    expect((await auth.switchActiveChurch('ig-9')).success).toBe(true);
  });

  it('Ancião nunca troca de igreja', async () => {
    const auth = await load();
    await loginAs(auth, 'ELDER');
    userFindUnique.mockResolvedValue(dbUser('ELDER', []));
    expect((await auth.switchActiveChurch('ig-9')).success).toBe(false);
  });

  it('Pastor sem vínculos não recebe a lista de todas as igrejas ativas como contexto', async () => {
    const auth = await load();
    await loginAs(auth, 'PASTOR');
    userFindUnique.mockResolvedValue(dbUser('PASTOR', []));
    cookieJar['active_church_id'] = 'ig-9'; // cookie forjado no cliente
    const ctx = await auth.getActiveChurchContext();
    expect(ctx.availableChurches).toEqual([]);
    expect(ctx.activeChurch).toBeNull();
    expect(churchFindMany).not.toHaveBeenCalled();
  });
});

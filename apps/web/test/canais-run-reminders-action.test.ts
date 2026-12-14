import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as authService from '../src/lib/auth-service';

const routePost = vi.hoisted(() => vi.fn());

vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'app.exemplo.com' }) }));
vi.mock('@/app/api/cron/reminders/route', () => ({ POST: routePost }));

import { runRemindersNowAction } from '../src/app/canais/actions';

const base = { status: 'ACTIVE' as const, churchId: 'ig-1', pastorChurchIds: ['ig-1'], departmentMemberships: [] };
const perfis: Record<string, any> = {
  admin: { id: 'a', globalRole: 'ADMIN_MASTER', ...base },
  pastor: { id: 'p', globalRole: 'PASTOR', ...base },
  anciao: { id: 'e', globalRole: 'ELDER', ...base },
  gestor: { id: 'g', globalRole: 'USER', ...base, departmentMemberships: [{ departmentId: 'd', role: 'MANAGER' }] },
  membro: { id: 'm', globalRole: 'USER', ...base },
};

function loginAs(key: string | null) {
  if (!key) {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    vi.mocked(authService.getCurrentUserContext).mockResolvedValue(null as never);
    return;
  }
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[key].id } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[key] as never);
}

describe('runRemindersNowAction (S14)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'segredo-de-teste';
    routePost.mockResolvedValue(
      new Response(JSON.stringify({ success: true, processed: 3, successCount: 2, failureCount: 1 }), { status: 200 })
    );
  });

  it.each(['pastor', 'anciao', 'gestor', 'membro', null])('%s: negado e a rotina não é chamada', async (quem) => {
    loginAs(quem as string | null);
    const res = await runRemindersNowAction();
    expect(res.success).toBe(false);
    expect(routePost).not.toHaveBeenCalled();
  });

  it('admin: dispara a rotina com Bearer do CRON_SECRET (só no servidor)', async () => {
    loginAs('admin');
    const res = await runRemindersNowAction();
    expect(res).toEqual({ success: true, processed: 3, successCount: 2, failureCount: 1 });
    const req = routePost.mock.calls[0][0] as Request;
    expect(req.headers.get('authorization')).toBe('Bearer segredo-de-teste');
    expect(JSON.stringify(res)).not.toContain('segredo-de-teste');
  });

  it('sem CRON_SECRET: falha fechado, sem chamar a rotina', async () => {
    loginAs('admin');
    delete process.env.CRON_SECRET;
    const res = await runRemindersNowAction();
    expect(res.success).toBe(false);
    expect(routePost).not.toHaveBeenCalled();
    // nome da variável de ambiente não pode vazar para a tela
    expect(JSON.stringify(res)).not.toContain('CRON_SECRET');
    expect(res.error).toMatch(/não está configurada/);
  });

  it('propaga erro da rotina sem vazar detalhes', async () => {
    loginAs('admin');
    routePost.mockResolvedValue(new Response(JSON.stringify({ success: false, error: 'Falhou' }), { status: 500 }));
    expect(await runRemindersNowAction()).toEqual({ success: false, error: 'Falhou' });
  });
});

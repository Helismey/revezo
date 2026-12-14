import { describe, expect, it, vi, beforeEach } from 'vitest';

const TECNICO = 'PrismaClientKnownRequestError: connection pool timeout at tx.user.update (CRON_SECRET=abc)';

const mocks = vi.hoisted(() => ({
  startMfaSetup: vi.fn(),
}));

vi.mock('@revezo/db', () => ({
  addUnavailablePeriodWithAudit: vi.fn(),
  removeUnavailablePeriodWithAudit: vi.fn(),
  setPreferredWeekdaysWithAudit: vi.fn(),
  createChurchWithAudit: vi.fn(),
  updateChurchWithAudit: vi.fn(),
  updateUserProfileWithAudit: vi.fn(),
  prisma: {},
}));
vi.mock('@/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
  startMfaSetup: mocks.startMfaSetup,
}));

import * as db from '@revezo/db';
import * as auth from '@/lib/auth-service';
import { POST as indispPost, DELETE as indispDelete } from '../src/app/api/disponibilidade/indisponibilidade/route';
import { POST as prefPost } from '../src/app/api/disponibilidade/preferencias/route';
import { POST as igrejaPost, PUT as igrejaPut } from '../src/app/api/igrejas/route';
import { PUT as perfilPut } from '../src/app/api/perfil/route';
import { POST as mfaSetup } from '../src/app/api/auth/mfa/setup/route';

const admin = { id: 'u1', status: 'ACTIVE', globalRole: 'ADMIN_MASTER', churchId: 'c1', departmentMemberships: [] };

const json = (url: string, method: string, body: unknown) =>
  new Request(`http://x${url}`, { method, body: JSON.stringify(body) });

async function semVazamento(res: Response, status = 500) {
  expect(res.status).toBe(status);
  const text = await res.text();
  expect(text).not.toContain('Prisma');
  expect(text).not.toContain('CRON_SECRET');
  expect(text).not.toContain('connection pool');
  const body = JSON.parse(text);
  expect(String(body.error)).toMatch(/Não foi possível/);
  return body;
}

describe('rotas não devolvem err.message cru ao usuário (mensagem genérica pt-BR + log do erro real)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(auth.getSession).mockResolvedValue({ userId: 'u1' } as never);
    vi.mocked(auth.getCurrentUserContext).mockResolvedValue(admin as never);
  });

  it('POST /api/disponibilidade/indisponibilidade', async () => {
    vi.mocked(db.addUnavailablePeriodWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await indispPost(
      json('/api/disponibilidade/indisponibilidade', 'POST', {
        from: '2030-01-10T00:00:00.000Z',
        to: '2030-01-12T00:00:00.000Z',
      })
    );
    if (res.status === 400) {
      // contrato do corpo mudou: o teste precisa enxergar a falha de banco, não a de validação
      throw new Error('corpo de teste inválido: ' + (await res.text()));
    }
    await semVazamento(res);
    expect(console.error).toHaveBeenCalled();
  });

  it('DELETE /api/disponibilidade/indisponibilidade', async () => {
    vi.mocked(db.removeUnavailablePeriodWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await indispDelete(
      json('/api/disponibilidade/indisponibilidade', 'DELETE', { availabilityId: 'a1' })
    );
    await semVazamento(res);
  });

  it('POST /api/disponibilidade/preferencias', async () => {
    vi.mocked(db.setPreferredWeekdaysWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await prefPost(json('/api/disponibilidade/preferencias', 'POST', { weekdays: [0, 3] }));
    await semVazamento(res);
  });

  it('POST /api/igrejas', async () => {
    vi.mocked(db.createChurchWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await igrejaPost(json('/api/igrejas', 'POST', { name: 'Igreja Central', slug: 'central' }));
    await semVazamento(res);
  });

  it('PUT /api/igrejas', async () => {
    vi.mocked(db.updateChurchWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await igrejaPut(json('/api/igrejas', 'PUT', { churchId: 'c1', name: 'Igreja Central' }));
    await semVazamento(res);
  });

  it('PUT /api/perfil', async () => {
    vi.mocked(db.updateUserProfileWithAudit).mockRejectedValue(new Error(TECNICO));
    const res = await perfilPut(json('/api/perfil', 'PUT', { name: 'Ana Souza' }));
    await semVazamento(res);
  });
});

describe('POST /api/auth/mfa/setup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('falha inesperada vira 500 genérico em pt-BR (antes escapava como exceção não tratada)', async () => {
    vi.mocked(auth.getSession).mockResolvedValue({ userId: 'u1' } as never);
    mocks.startMfaSetup.mockRejectedValue(new Error(TECNICO));
    const res = await mfaSetup();
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('Prisma');
    expect(JSON.parse(text).error).toMatch(/Não foi possível/);
    expect(console.error).toHaveBeenCalled();
  });

  it('falha ao ler a sessão também é tratada', async () => {
    vi.mocked(auth.getSession).mockRejectedValue(new Error(TECNICO));
    const res = await mfaSetup();
    expect(res.status).toBe(500);
  });

  it('sem sessão continua 401 e sucesso continua devolvendo o resultado', async () => {
    vi.mocked(auth.getSession).mockResolvedValueOnce(null as never);
    expect((await mfaSetup()).status).toBe(401);

    vi.mocked(auth.getSession).mockResolvedValue({ userId: 'u1' } as never);
    mocks.startMfaSetup.mockResolvedValue({ success: true, otpauthUrl: 'otpauth://x' });
    const ok = await mfaSetup();
    expect(ok.status).toBe(200);
  });
});

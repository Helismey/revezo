import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  recordAttempt: vi.fn(),
  notifyPasswordReset: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@revezo/db', () => ({ requestPasswordResetToken: vi.fn() }));
vi.mock('@/services/notifications/event-notifications', () => ({
  runAfterResponse: (_l: string, task: () => Promise<unknown>) => void task(),
  notifyPasswordReset: h.notifyPasswordReset,
}));
vi.mock('@/lib/auth-service', () => ({
  passwordResetRateLimiter: { recordAttempt: h.recordAttempt },
}));

import { requestPasswordResetToken } from '@revezo/db';
import { POST } from '../src/app/api/auth/forgot-password/route';

const req = (email = 'Ana@Example.com') =>
  new Request('http://localhost/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({ email }),
  });

describe('B4: recuperação de senha respeita a cota por e-mail (além da cota por IP)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.recordAttempt.mockResolvedValue({ blocked: false });
    vi.mocked(requestPasswordResetToken).mockResolvedValue({ rawToken: 'tok', userFound: true } as never);
  });

  it('cota por e-mail estourada: não gera token, não envia e responde igual ao caso normal', async () => {
    const normal = await (await POST(req())).json();

    h.recordAttempt.mockImplementation(async (key: string) => ({ blocked: key.startsWith('email:') }));
    vi.mocked(requestPasswordResetToken).mockClear();
    h.notifyPasswordReset.mockClear();
    const res = await POST(req());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual(normal);
    expect(requestPasswordResetToken).not.toHaveBeenCalled();
    expect(h.notifyPasswordReset).not.toHaveBeenCalled();
    expect(h.recordAttempt).toHaveBeenCalledWith('email:ana@example.com');
  });

  it('cota por IP continua devolvendo 429', async () => {
    h.recordAttempt.mockResolvedValue({ blocked: true });
    const res = await POST(req());
    expect(res.status).toBe(429);
    expect(requestPasswordResetToken).not.toHaveBeenCalled();
  });
});

describe('B5: tempo de resposta uniforme (conta existente x inexistente)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.recordAttempt.mockResolvedValue({ blocked: false });
  });
  afterEach(() => vi.useRealTimers());

  it('os dois caminhos levam pelo menos o tempo mínimo e devolvem corpo idêntico', async () => {
    vi.mocked(requestPasswordResetToken).mockResolvedValueOnce({ rawToken: 'tok', userFound: true } as never);
    const t0 = Date.now();
    const a = await POST(req());
    const dtExiste = Date.now() - t0;

    vi.mocked(requestPasswordResetToken).mockResolvedValueOnce({ success: true, userFound: false } as never);
    const t1 = Date.now();
    const b = await POST(req('naoexiste@example.com'));
    const dtNaoExiste = Date.now() - t1;

    expect(dtExiste).toBeGreaterThanOrEqual(350);
    expect(dtNaoExiste).toBeGreaterThanOrEqual(350);
    expect(await a.json()).toEqual(await b.json());
  });
});

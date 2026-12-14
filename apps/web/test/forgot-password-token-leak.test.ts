import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@revezo/db', () => ({
  requestPasswordResetToken: vi.fn(),
}));

const notifyPasswordReset = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/services/notifications/event-notifications', () => ({
  // sem escopo de requisição: executa a tarefa de imediato
  runAfterResponse: (_label: string, task: () => Promise<unknown>) => void task(),
  notifyPasswordReset,
}));

vi.mock('@/lib/auth-service', () => ({
  passwordResetRateLimiter: {
    recordAttempt: vi.fn().mockResolvedValue({ blocked: false }),
  },
}));

import { requestPasswordResetToken } from '@revezo/db';
import { POST } from '../src/app/api/auth/forgot-password/route';
import { isE2eMockTokenAllowed, E2E_MOCK_TOKEN } from '../src/lib/e2e-mock-token';

const RAW_TOKEN = 'token-secreto-123';

function makeRequest() {
  return new Request('http://localhost/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'ana@example.com' }),
  });
}

describe('POST /api/auth/forgot-password não vaza o token', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.mocked(requestPasswordResetToken).mockResolvedValue({ rawToken: RAW_TOKEN } as never);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  for (const env of ['development', 'test', 'production']) {
    it(`não devolve o token na resposta HTTP (NODE_ENV=${env})`, async () => {
      (process.env as Record<string, string>).NODE_ENV = env;
      const res = await POST(makeRequest());
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(text).not.toContain(RAW_TOKEN);
      expect(JSON.parse(text)).not.toHaveProperty('devToken');
    });
  }

  it('entrega o link pelo dispatcher/e-mail e nunca o escreve em log, em nenhum ambiente', async () => {
    for (const env of ['development', 'production']) {
      (process.env as Record<string, string>).NODE_ENV = env;
      await POST(makeRequest());
    }
    expect(notifyPasswordReset).toHaveBeenCalledWith({ email: 'ana@example.com', rawToken: RAW_TOKEN });
    expect(console.log).not.toHaveBeenCalled();
  });

  it('resposta neutra e sem envio quando a conta não existe', async () => {
    vi.mocked(requestPasswordResetToken).mockResolvedValue({ success: true, userFound: false } as never);
    notifyPasswordReset.mockClear();
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(notifyPasswordReset).not.toHaveBeenCalled();
  });

  it('não escreve o token nos logs fora de desenvolvimento', async () => {
    (process.env as Record<string, string>).NODE_ENV = 'production';
    await POST(makeRequest());
    expect(console.log).not.toHaveBeenCalled();
  });
});

describe('token fictício de confirmação E2E', () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('fica desligado por padrão', () => {
    (process.env as Record<string, string>).NODE_ENV = 'development';
    delete process.env.ALLOW_E2E_MOCK_TOKENS;
    expect(isE2eMockTokenAllowed(E2E_MOCK_TOKEN)).toBe(false);
  });

  it('liga apenas com flag explícita fora de produção', () => {
    (process.env as Record<string, string>).NODE_ENV = 'development';
    process.env.ALLOW_E2E_MOCK_TOKENS = 'true';
    expect(isE2eMockTokenAllowed(E2E_MOCK_TOKEN)).toBe(true);
    expect(isE2eMockTokenAllowed('outro-token')).toBe(false);
  });

  it('nunca liga em produção, mesmo com a flag', () => {
    (process.env as Record<string, string>).NODE_ENV = 'production';
    process.env.ALLOW_E2E_MOCK_TOKENS = 'true';
    expect(isE2eMockTokenAllowed(E2E_MOCK_TOKEN)).toBe(false);
  });
});

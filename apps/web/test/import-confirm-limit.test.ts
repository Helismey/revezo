import { describe, expect, it, vi, beforeEach } from 'vitest';
import { POST } from '../src/app/api/membros/importar/confirmar/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

vi.mock('@revezo/db', () => ({
  prisma: {},
  batchImportMembersWithAudit: vi.fn(),
}));

vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));

function makeRows(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    name: `Membro Numero ${i}`,
    email: `membro${i}@exemplo.org`,
  }));
}

let userSeq = 0;
function login() {
  const id = `usr_admin_${++userSeq}`;
  vi.mocked(authService.getSession).mockResolvedValue({ userId: id } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue({
    id,
    globalRole: 'ADMIN_MASTER',
    status: 'ACTIVE',
    churchId: 'ch1',
    departmentMemberships: [],
  } as never);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({ activeChurch: { id: 'ch1' } } as never);
}

function req(body: string) {
  return new Request('https://revezo.com.br/api/membros/importar/confirmar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

describe('POST /api/membros/importar/confirmar — teto e abuso (Q-16/M-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    login();
    vi.mocked(db.batchImportMembersWithAudit).mockResolvedValue({
      total: 0, created: 0, updated: 0, skipped: 0, errors: [],
    });
  });

  it('aceita 1000 linhas', async () => {
    const res = await POST(req(JSON.stringify({ rows: makeRows(1000) })));
    expect(res.status).toBe(200);
    expect(db.batchImportMembersWithAudit).toHaveBeenCalledTimes(1);
  });

  it('rejeita 1001 linhas com 400 sem tocar no banco', async () => {
    const res = await POST(req(JSON.stringify({ rows: makeRows(1001) })));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain('1000');
    expect(db.batchImportMembersWithAudit).not.toHaveBeenCalled();
  });

  it('rejeita corpo acima do limite com 413 sem tocar no banco', async () => {
    const big = JSON.stringify({ rows: makeRows(1), lixo: 'x'.repeat(5 * 1024 * 1024 + 1) });
    const res = await POST(req(big));
    expect(res.status).toBe(413);
    expect(db.batchImportMembersWithAudit).not.toHaveBeenCalled();
  });

  it('aplica rate limit por usuário (429 após o limite)', async () => {
    const body = JSON.stringify({ rows: makeRows(1) });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await POST(req(body))).status);
    expect(statuses).toContain(429);
    expect(statuses[0]).toBe(200);
  });
});

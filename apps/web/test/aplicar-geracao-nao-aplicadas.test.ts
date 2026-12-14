import { describe, expect, it, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  apply: vi.fn(),
  prisma: {
    program: { findUnique: vi.fn() },
    programSlot: { findMany: vi.fn() },
  },
}));

vi.mock('@revezo/db', () => ({ applyAutoScheduleWithLock: h.apply, prisma: h.prisma }));
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn().mockResolvedValue({ userId: 'u1', name: 'Admin' }),
  getCurrentUserContext: vi.fn().mockResolvedValue({
    id: 'u1',
    globalRole: 'ADMIN_MASTER',
    status: 'ACTIVE',
    churchId: null,
    pastorChurchIds: [],
    departmentMemberships: [],
  }),
}));
vi.mock('../src/services/notifications/event-notifications', () => ({
  runAfterResponse: vi.fn(),
  notifyLeadersPreliminarySchedule: vi.fn(),
}));

import { POST } from '../src/app/api/escalas/aplicar-geracao/route';

const req = (assignments: { slotId: string; userId: string }[]) =>
  new Request('http://localhost/api/escalas/aplicar-geracao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ programId: 'p1', assignments }),
  });

describe('/api/escalas/aplicar-geracao: informa quantas propostas não foram aplicadas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.prisma.program.findUnique.mockResolvedValue({ churchId: 'c1' });
    h.prisma.programSlot.findMany.mockResolvedValue([{ departmentId: 'd1' }]);
  });

  it('devolve notAppliedCount e a mensagem com o total que ficou de fora', async () => {
    h.apply.mockResolvedValue({ success: true, createdCount: 1, assignments: [], status: 'PENDING', requiresLeaderApproval: false });
    const res = await POST(
      req([
        { slotId: 's1', userId: 'a' },
        { slotId: 's2', userId: 'b' },
        { slotId: 's3', userId: 'c' },
      ]),
    );
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.requestedCount).toBe(3);
    expect(json.data.notAppliedCount).toBe(2);
    expect(json.message).toContain('2 não aplicada(s)');
  });

  it('sem pulos, a mensagem segue a de sempre', async () => {
    h.apply.mockResolvedValue({ success: true, createdCount: 1, assignments: [], status: 'PENDING', requiresLeaderApproval: false });
    const json = await (await POST(req([{ slotId: 's1', userId: 'a' }]))).json();
    expect(json.data.notAppliedCount).toBe(0);
    expect(json.message).toBe('1 escala(s) gerada(s) e atribuída(s) com sucesso!');
  });
});

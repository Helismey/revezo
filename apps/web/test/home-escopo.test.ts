import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * S2 (padrão semelhante): na home, a contagem de trocas pendentes tinha duas chaves `assignment`
 * no mesmo objeto; a segunda sobrescrevia a primeira e o gestor perdia o filtro de igreja.
 */
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));
vi.mock('../src/components/Icons', () => ({
  CalendarBlank: () => null, Warning: () => null, ArrowsLeftRight: () => null, ChartBar: () => null, Check: () => null,
}));
vi.mock('../src/components/ActionSubmitButton', () => ({ ActionSubmitButton: () => null }));
vi.mock('../src/app/_actions/assignment-actions', () => ({
  confirmAssignmentAction: vi.fn(),
  declineAssignmentAction: vi.fn(),
}));
vi.mock('@revezo/db', () => ({
  prisma: {
    assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    user: { count: vi.fn().mockResolvedValue(0) },
    program: { count: vi.fn().mockResolvedValue(0) },
    programSlot: { findMany: vi.fn().mockResolvedValue([]) },
    swapRequest: { count: vi.fn().mockResolvedValue(0) },
  },
}));

import { prisma } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import DashboardPage from '../src/app/page';

const IGREJA = 'igreja-1';
const base = { status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [] as string[] };

const perfis: Record<string, any> = {
  gestor: { ...base, id: 'g1', globalRole: 'USER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MANAGER' }] },
  anciao: { ...base, id: 'e1', globalRole: 'ELDER', departmentMemberships: [] },
};

function entrar(perfil: string) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'Ana Maria' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({ activeChurch: { id: IGREJA } } as never);
}

describe('home: escopo da contagem de trocas pendentes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('gestor: filtra por departamento E por igreja ao mesmo tempo', async () => {
    entrar('gestor');
    await DashboardPage();

    const where = (vi.mocked(prisma.swapRequest.count).mock.calls[0][0] as any).where;
    expect(where.status).toBe('PENDING_MANAGER');
    expect(where.assignment.slot.departmentId).toEqual({ in: ['dept-a'] });
    expect(where.assignment.slot.department).toEqual({ churchId: IGREJA });
  });

  it('gestor: cadastros, escalas preliminares e trocas são contados no escopo dele', async () => {
    entrar('gestor');
    await DashboardPage();

    const escalas = (vi.mocked(prisma.assignment.count).mock.calls[0][0] as any).where;
    expect(escalas.status).toBe('PENDING_APPROVAL');
    expect(escalas.slot.departmentId).toEqual({ in: ['dept-a'] });
    expect(escalas.slot.department).toEqual({ churchId: IGREJA });
    expect(vi.mocked(prisma.user.count).mock.calls.some((c) => (c[0] as any).where.status === 'PENDING')).toBe(true);
  });

  it('ancião: filtra pela igreja, sem restrição de departamento', async () => {
    entrar('anciao');
    await DashboardPage();

    const where = (vi.mocked(prisma.swapRequest.count).mock.calls[0][0] as any).where;
    expect(where.assignment.slot.departmentId).toBeUndefined();
    expect(where.assignment.slot.department).toEqual({ churchId: IGREJA });
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * S2: a consulta de escalas pendentes de /aprovacoes tinha duas chaves `slot` no mesmo objeto
 * (a segunda sobrescrevia a primeira) e anulava o filtro de departamento do gestor.
 */
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));
vi.mock('../src/app/aprovacoes/AprovacoesClient', () => ({ AprovacoesClient: () => null }));
vi.mock('@revezo/db', () => ({
  prisma: {
    user: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    department: { findMany: vi.fn().mockResolvedValue([]) },
    assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    swapRequest: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
  },
}));

import { prisma } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import AprovacoesPage from '../src/app/aprovacoes/page';

const IGREJA = 'igreja-1';

const perfis: Record<string, any> = {
  gestor: {
    id: 'g1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [
      { departmentId: 'dept-a', role: 'MANAGER' },
      { departmentId: 'dept-b', role: 'MEMBER' },
    ],
  },
  anciao: {
    id: 'e1', globalRole: 'ELDER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [],
  },
  pastor: {
    id: 'p1', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: [IGREJA],
    departmentMemberships: [],
  },
  admin: {
    id: 'a1', globalRole: 'ADMIN_MASTER', status: 'ACTIVE', churchId: null, pastorChurchIds: [],
    departmentMemberships: [],
  },
  membro: {
    id: 'm1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }],
  },
};

function entrar(perfil: string) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'X' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({
    church: { id: IGREJA },
    activeChurch: { id: IGREJA },
  } as never);
}

async function whereDasEscalasPendentes() {
  await AprovacoesPage({ searchParams: Promise.resolve({ aba: 'escalas' }) });
  const call = vi.mocked(prisma.assignment.findMany).mock.calls[0][0] as any;
  return call.where;
}

describe('/aprovacoes: escopo da consulta de escalas pendentes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('gestor: mantém o filtro de departamento E o de igreja na mesma condição de slot', async () => {
    entrar('gestor');
    const where = await whereDasEscalasPendentes();

    expect(where.status).toBe('PENDING_APPROVAL');
    expect(where.slot.departmentId).toEqual({ in: ['dept-a'] });
    expect(where.slot.department).toEqual({ churchId: IGREJA });
  });

  it.each(['anciao', 'pastor', 'admin'])('%s: vê o escopo da igreja ativa, sem filtro de departamento', async (perfil) => {
    entrar(perfil);
    const where = await whereDasEscalasPendentes();

    expect(where.slot.departmentId).toBeUndefined();
    expect(where.slot.department).toEqual({ churchId: IGREJA });
  });

  it('membro comum é redirecionado e nenhuma consulta é feita', async () => {
    entrar('membro');
    await expect(AprovacoesPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:/');
    expect(prisma.assignment.findMany).not.toHaveBeenCalled();
  });
});

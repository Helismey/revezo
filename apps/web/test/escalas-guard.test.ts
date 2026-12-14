import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * S1: /escalas não tinha guard de página nem filtro por escopo: qualquer usuário logado recebia
 * programas, atribuições e voluntários com disponibilidades. Agora o servidor exige
 * can('assignment:create') e filtra os dados pelo escopo (igreja ativa e, para gestor, departamentos).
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
vi.mock('../src/app/escalas/EscalasTabs', () => ({ EscalasTabs: () => null }));
vi.mock('@revezo/db', () => ({
  getOpenSlotsWithSuggestions: vi.fn().mockResolvedValue([]),
  prisma: {
    program: { findMany: vi.fn().mockResolvedValue([]) },
    user: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { prisma } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import EscalasPage from '../src/app/escalas/page';

const IGREJA = 'igreja-1';

const perfis: Record<string, any> = {
  membro: {
    id: 'm1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }],
  },
  semVinculo: {
    id: 'm2', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [],
  },
  gestor: {
    id: 'g1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [
      { departmentId: 'dept-a', role: 'MANAGER' },
      { departmentId: 'dept-b', role: 'MEMBER' },
    ],
  },
  gestorDeOutraIgreja: {
    id: 'g2', globalRole: 'USER', status: 'ACTIVE', churchId: 'igreja-2', pastorChurchIds: [],
    departmentMemberships: [{ departmentId: 'dept-x', role: 'MANAGER' }],
  },
  anciao: {
    id: 'e1', globalRole: 'ELDER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [],
  },
  pastor: {
    id: 'p1', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: [IGREJA],
    departmentMemberships: [],
  },
  pastorOutraIgreja: {
    id: 'p2', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: ['igreja-2'],
    departmentMemberships: [],
  },
  admin: {
    id: 'a1', globalRole: 'ADMIN_MASTER', status: 'ACTIVE', churchId: null, pastorChurchIds: [],
    departmentMemberships: [],
  },
};

function entrar(perfil: string, activeChurchId: string | null = IGREJA) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'X' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({
    church: activeChurchId ? { id: activeChurchId } : null,
    activeChurch: activeChurchId ? { id: activeChurchId } : null,
  } as never);
}

const programWhere = () => (vi.mocked(prisma.program.findMany).mock.calls[0][0] as any);
const userWhere = () => (vi.mocked(prisma.user.findMany).mock.calls[0][0] as any);

describe('/escalas: guard de página e escopo dos dados', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem sessão vai para o login, sem consultar o banco', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    await expect(EscalasPage()).rejects.toThrow('REDIRECT:/login');
    expect(prisma.program.findMany).not.toHaveBeenCalled();
  });

  it.each(['membro', 'semVinculo', 'gestorDeOutraIgreja', 'pastorOutraIgreja'])(
    '%s é redirecionado para / e nenhum dado é carregado',
    async (perfil) => {
      entrar(perfil);
      await expect(EscalasPage()).rejects.toThrow('REDIRECT:/');
      expect(prisma.program.findMany).not.toHaveBeenCalled();
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    }
  );

  it('conta sem igreja ativa (não admin) falha fechado: redireciona e não carrega nada', async () => {
    entrar('anciao', null);
    await expect(EscalasPage()).rejects.toThrow('REDIRECT:/');
    expect(prisma.program.findMany).not.toHaveBeenCalled();
  });

  it('gestor: programas, slots e voluntários ficam restritos aos seus departamentos e à igreja ativa', async () => {
    entrar('gestor');
    await EscalasPage();

    const p = programWhere();
    expect(p.where.churchId).toBe(IGREJA);
    expect(p.where.slots).toEqual({ some: { departmentId: { in: ['dept-a'] } } });
    expect(p.include.slots.where).toEqual({ departmentId: { in: ['dept-a'] } });

    const u = userWhere();
    expect(u.where.churchId).toBe(IGREJA);
    expect(u.where.status).toBe('ACTIVE');
    expect(u.where.memberships).toEqual({ some: { departmentId: { in: ['dept-a'] } } });
    // Não revela vínculos do voluntário com departamentos que o gestor não gerencia.
    expect(u.select.memberships.where).toEqual({ departmentId: { in: ['dept-a'] } });
  });

  it.each(['anciao', 'pastor', 'admin'])('%s: vê o escopo da igreja ativa, sem restrição de departamento', async (perfil) => {
    entrar(perfil);
    await EscalasPage();

    const p = programWhere();
    expect(p.where).toEqual({ churchId: IGREJA });
    expect(p.include.slots.where).toBeUndefined();

    const u = userWhere();
    expect(u.where).toEqual({ status: 'ACTIVE', churchId: IGREJA });
    expect(u.select.memberships.where).toBeUndefined();
  });

  it('ADMIN_MASTER sem igreja ativa continua com acesso global (sem filtro de igreja)', async () => {
    entrar('admin', null);
    await EscalasPage();
    expect(programWhere().where).toEqual({});
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@revezo/db', () => ({
  prisma: {
    swapRequest: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    user: { count: vi.fn().mockResolvedValue(0) },
    assignment: { count: vi.fn().mockResolvedValue(0) },
  },
}));

import { prisma } from '@revezo/db';
import {
  buildPendingSwapWhere,
  countPendingSwapsForApprover,
  getApprovalCounts,
  getApprovalPermissions,
  getPendingSwapsForApprover,
  pickApprovalTab,
} from '../src/lib/approvals';

const A = 'igreja-a';
const B = 'igreja-b';
const base = { status: 'ACTIVE' as const, churchId: A as string | null, pastorChurchIds: [] as string[] };

const perfis = {
  gestor: { ...base, id: 'g', globalRole: 'USER' as const, departmentMemberships: [{ departmentId: 'dept-1', role: 'MANAGER' as const }, { departmentId: 'dept-2', role: 'MEMBER' as const }] },
  anciao: { ...base, id: 'e', globalRole: 'ELDER' as const, departmentMemberships: [] },
  anciaoSemIgreja: { ...base, id: 'e0', churchId: null, globalRole: 'ELDER' as const, departmentMemberships: [] },
  pastor: { ...base, id: 'p', churchId: null, globalRole: 'PASTOR' as const, pastorChurchIds: [A], departmentMemberships: [] },
  pastorSemIgrejas: { ...base, id: 'p0', churchId: null, globalRole: 'PASTOR' as const, departmentMemberships: [] },
  admin: { ...base, id: 'a', churchId: null, globalRole: 'ADMIN_MASTER' as const, departmentMemberships: [] },
  voluntario: { ...base, id: 'v', globalRole: 'USER' as const, departmentMemberships: [{ departmentId: 'dept-1', role: 'MEMBER' as const }] },
};

describe('buildPendingSwapWhere: escopo das trocas pendentes (item 1 da U2)', () => {
  it('voluntário (sem gestão): nada é listado', () => {
    expect(buildPendingSwapWhere(perfis.voluntario, A)).toBeNull();
    expect(buildPendingSwapWhere(perfis.voluntario, null)).toBeNull();
  });

  it('gestor: só os departamentos que gerencia, dentro da igreja ativa', () => {
    expect(buildPendingSwapWhere(perfis.gestor, A)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { departmentId: { in: ['dept-1'] }, department: { churchId: A } } },
    });
  });

  it('ancião: a igreja ativa, sem filtro de departamento', () => {
    expect(buildPendingSwapWhere(perfis.anciao, A)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { department: { churchId: A } } },
    });
  });

  it('pastor: igreja ativa entre as suas', () => {
    expect(buildPendingSwapWhere(perfis.pastor, A)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { department: { churchId: A } } },
    });
  });

  it('REGRESSÃO: pastor com igreja ativa que não é dele NÃO cai em filtro vazio (antes `{}` listava tudo)', () => {
    expect(buildPendingSwapWhere(perfis.pastor, B)).toBeNull();
  });

  it('REGRESSÃO: ancião com igreja ativa diferente da dele não vê pedidos de outra igreja', () => {
    expect(buildPendingSwapWhere(perfis.anciao, B)).toBeNull();
  });

  it('REGRESSÃO: ancião sem igreja não casa com departamentos sem igreja (churchId nulo)', () => {
    expect(buildPendingSwapWhere(perfis.anciaoSemIgreja, null)).toBeNull();
    expect(buildPendingSwapWhere(perfis.anciaoSemIgreja, A)).toBeNull();
  });

  it('pastor sem congregações: nada (e não `in: []` ambíguo)', () => {
    expect(buildPendingSwapWhere(perfis.pastorSemIgrejas, null)).toBeNull();
    expect(buildPendingSwapWhere(perfis.pastorSemIgrejas, A)).toBeNull();
  });

  it('admin: a igreja ativa; sem igreja ativa, todas', () => {
    expect(buildPendingSwapWhere(perfis.admin, B)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { department: { churchId: B } } },
    });
    expect(buildPendingSwapWhere(perfis.admin, null)).toEqual({ status: 'PENDING_MANAGER' });
  });

  it('sem igreja ativa: pastor nas suas igrejas, ancião na dele, gestor nos seus departamentos', () => {
    expect(buildPendingSwapWhere(perfis.pastor, null)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { department: { churchId: { in: [A] } } } },
    });
    expect(buildPendingSwapWhere(perfis.anciao, null)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { department: { churchId: A } } },
    });
    expect(buildPendingSwapWhere(perfis.gestor, null)).toEqual({
      status: 'PENDING_MANAGER',
      assignment: { slot: { departmentId: { in: ['dept-1'] } } },
    });
  });

  it('sem contexto: nada', () => {
    expect(buildPendingSwapWhere(null, A)).toBeNull();
  });
});

describe('getPendingSwapsForApprover / countPendingSwapsForApprover', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem escopo: não consulta o banco e devolve vazio', async () => {
    expect(await getPendingSwapsForApprover(perfis.voluntario, A)).toEqual([]);
    expect(await countPendingSwapsForApprover(perfis.pastor, B)).toBe(0);
    expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
    expect(prisma.swapRequest.count).not.toHaveBeenCalled();
  });

  it('com escopo: consulta com o mesmo filtro da contagem', async () => {
    await getPendingSwapsForApprover(perfis.gestor, A);
    await countPendingSwapsForApprover(perfis.gestor, A);
    const listWhere = (vi.mocked(prisma.swapRequest.findMany).mock.calls[0][0] as any).where;
    const countWhere = (vi.mocked(prisma.swapRequest.count).mock.calls[0][0] as any).where;
    expect(listWhere).toEqual(countWhere);
    expect(listWhere.assignment.slot.departmentId).toEqual({ in: ['dept-1'] });
  });
});

describe('getApprovalPermissions: abas por perfil (decisão no servidor)', () => {
  it.each([
    ['gestor', { cadastros: true, escalas: true, trocas: true }],
    ['anciao', { cadastros: true, escalas: true, trocas: true }],
    ['pastor', { cadastros: true, escalas: true, trocas: true }],
    ['admin', { cadastros: true, escalas: true, trocas: true }],
    ['voluntario', { cadastros: false, escalas: false, trocas: false }],
  ] as const)('%s', (perfil, esperado) => {
    expect(getApprovalPermissions(perfis[perfil], A)).toEqual(esperado);
  });

  it('pastor sem congregações não recebe a aba Trocas nem Cadastros', () => {
    const p = getApprovalPermissions(perfis.pastorSemIgrejas, A);
    expect(p.trocas).toBe(false);
    expect(p.cadastros).toBe(false);
  });

  it('pastor com igreja ativa que não é dele: sem aba Trocas', () => {
    expect(getApprovalPermissions(perfis.pastor, B).trocas).toBe(false);
  });

  it('sem contexto: nenhuma aba', () => {
    expect(getApprovalPermissions(null, A)).toEqual({ cadastros: false, escalas: false, trocas: false });
  });
});

describe('pickApprovalTab', () => {
  const todas = { cadastros: true, escalas: true, trocas: true };

  it('primeira aba com pendência, na ordem Cadastros, Escalas, Trocas', () => {
    expect(pickApprovalTab(undefined, todas, { cadastros: 2, escalas: 1, trocas: 1 })).toBe('cadastros');
    expect(pickApprovalTab(undefined, todas, { cadastros: 0, escalas: 1, trocas: 1 })).toBe('escalas');
    expect(pickApprovalTab(undefined, todas, { cadastros: 0, escalas: 0, trocas: 3 })).toBe('trocas');
  });

  it('sem pendência: a primeira disponível', () => {
    expect(pickApprovalTab(undefined, todas, { cadastros: 0, escalas: 0, trocas: 0 })).toBe('cadastros');
    expect(pickApprovalTab(undefined, { cadastros: false, escalas: true, trocas: true }, { cadastros: 0, escalas: 0, trocas: 0 })).toBe('escalas');
  });

  it('?aba explícito vence, mesmo sem pendência nela', () => {
    expect(pickApprovalTab('trocas', todas, { cadastros: 5, escalas: 5, trocas: 0 })).toBe('trocas');
  });

  it('?aba para aba sem permissão ou inválido é ignorado', () => {
    const semTrocas = { cadastros: true, escalas: true, trocas: false };
    expect(pickApprovalTab('trocas', semTrocas, { cadastros: 0, escalas: 2, trocas: 9 })).toBe('escalas');
    expect(pickApprovalTab('xpto', todas, { cadastros: 1, escalas: 0, trocas: 0 })).toBe('cadastros');
  });

  it('nenhuma permissão: null', () => {
    expect(pickApprovalTab('trocas', { cadastros: false, escalas: false, trocas: false }, { cadastros: 1, escalas: 1, trocas: 1 })).toBeNull();
  });
});

describe('getApprovalCounts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.count).mockResolvedValue(2);
    vi.mocked(prisma.assignment.count).mockResolvedValue(3);
    vi.mocked(prisma.swapRequest.count).mockResolvedValue(4);
  });

  it('soma as três filas e só consulta as que o usuário pode aprovar', async () => {
    const todos = await getApprovalCounts(perfis.anciao, A);
    expect(todos).toEqual({ cadastros: 2, escalas: 3, trocas: 4, total: 9 });

    vi.clearAllMocks();
    vi.mocked(prisma.user.count).mockResolvedValue(2);
    const vol = await getApprovalCounts(perfis.voluntario, A);
    expect(vol).toEqual({ cadastros: 0, escalas: 0, trocas: 0, total: 0 });
    expect(prisma.user.count).not.toHaveBeenCalled();
    expect(prisma.assignment.count).not.toHaveBeenCalled();
    expect(prisma.swapRequest.count).not.toHaveBeenCalled();
  });

  it('gestor: escalas e trocas contadas só nos departamentos dele', async () => {
    await getApprovalCounts(perfis.gestor, A);
    const escalas = (vi.mocked(prisma.assignment.count).mock.calls[0][0] as any).where;
    const trocas = (vi.mocked(prisma.swapRequest.count).mock.calls[0][0] as any).where;
    expect(escalas.slot.departmentId).toEqual({ in: ['dept-1'] });
    expect(trocas.assignment.slot.departmentId).toEqual({ in: ['dept-1'] });
  });
});

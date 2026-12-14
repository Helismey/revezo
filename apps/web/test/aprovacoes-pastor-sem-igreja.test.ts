import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * A1: Pastor sem PastorChurch (congregação ativa nula) era tratado como "sem filtro" nas filas de
 * aprovação e nos relatórios. Agora tudo falha fechado: lista vazia, 403 ou redirect.
 */
vi.mock('@revezo/db', () => ({
  prisma: {
    assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    user: { count: vi.fn().mockResolvedValue(0) },
    swapRequest: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
  },
  recordAudit: vi.fn().mockResolvedValue({ id: 'audit-mock' }),
  getScheduleHistory: vi.fn().mockResolvedValue({ events: [], pagination: {} }),
  getDepartmentParticipationReport: vi.fn().mockResolvedValue({ volunteers: [], departments: [], totals: {} }),
}));
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));

import * as db from '@revezo/db';
import * as auth from '../src/lib/auth-service';
import {
  buildPendingRegistrationWhere,
  buildPendingScheduleWhere,
  getApprovalPermissions,
} from '../src/lib/approvals';
import { GET as pendentes } from '../src/app/api/escalas/pendentes-aprovacao/route';
import { GET as participacao } from '../src/app/api/relatorios/participacao/route';
import { GET as historicoApi } from '../src/app/api/relatorios/historico-escalas/route';
import HistoricoPage from '../src/app/historico/page';

const base = { status: 'ACTIVE' as const, churchId: null as string | null, pastorChurchIds: [] as string[] };
const pastorSemIgreja = { ...base, id: 'p0', globalRole: 'PASTOR' as const, departmentMemberships: [] };
const pastorComIgreja = { ...pastorSemIgreja, id: 'p1', pastorChurchIds: ['igreja-a'] };
const admin = { ...base, id: 'a', globalRole: 'ADMIN_MASTER' as const, departmentMemberships: [] };
const semChurchCtx = { church: null, activeChurch: null, availableChurches: [], canSwitchChurch: false };

function logar(ctx: unknown, activeChurch: { id: string } | null) {
  vi.mocked(auth.getSession).mockResolvedValue({ userId: (ctx as { id: string }).id } as never);
  vi.mocked(auth.getCurrentUserContext).mockResolvedValue(ctx as never);
  vi.mocked(auth.getActiveChurchContext).mockResolvedValue({
    ...semChurchCtx,
    church: activeChurch,
    activeChurch,
  } as never);
}

beforeEach(() => vi.clearAllMocks());

describe('A1: filtros em lib/approvals falham fechado sem igreja ativa', () => {
  it('cadastros pendentes: pastor sem igreja não casa com nenhum usuário', () => {
    const w = buildPendingRegistrationWhere(pastorSemIgreja, null);
    expect(w).toEqual({ status: 'PENDING', id: { in: [] } });
  });

  it('cadastros pendentes: admin segue vendo todas; pastor com igreja vê a igreja', () => {
    expect(buildPendingRegistrationWhere(admin, null)).toEqual({ status: 'PENDING' });
    expect(buildPendingRegistrationWhere(pastorComIgreja, 'igreja-a')).toEqual({
      status: 'PENDING',
      churchId: 'igreja-a',
    });
  });

  it('escalas pendentes: pastor sem igreja não casa com nenhuma escala (antes: sem filtro)', () => {
    expect(buildPendingScheduleWhere(pastorSemIgreja, null)).toEqual({
      status: 'PENDING_APPROVAL',
      id: { in: [] },
    });
  });

  it('escalas pendentes: admin sem igreja ativa mantém visão global; pastor com igreja filtra', () => {
    expect(buildPendingScheduleWhere(admin, null)).toEqual({ status: 'PENDING_APPROVAL', slot: {} });
    expect(buildPendingScheduleWhere(pastorComIgreja, 'igreja-a')).toEqual({
      status: 'PENDING_APPROVAL',
      slot: { department: { churchId: 'igreja-a' } },
    });
  });

  it('permissões: pastor sem igreja não vê as abas cadastros/escalas', () => {
    const p = getApprovalPermissions(pastorSemIgreja, null);
    expect(p.cadastros).toBe(false);
    expect(p.escalas).toBe(false);
  });

  it('permissões: aba escalas exige schedule:approve na igreja ativa', () => {
    expect(getApprovalPermissions(pastorComIgreja, 'igreja-b').escalas).toBe(false);
    expect(getApprovalPermissions(pastorComIgreja, 'igreja-a').escalas).toBe(true);
    const anciao = { ...base, id: 'e', globalRole: 'ELDER' as const, churchId: 'igreja-a', departmentMemberships: [] };
    expect(getApprovalPermissions(anciao, 'igreja-b').escalas).toBe(false);
    expect(getApprovalPermissions(anciao, 'igreja-a').escalas).toBe(true);
  });
});

describe('A1: rotas e páginas', () => {
  it('/api/escalas/pendentes-aprovacao: pastor sem igreja recebe 403 e nada é consultado', async () => {
    logar(pastorSemIgreja, null);
    const res = await pendentes(new Request('http://localhost/api/escalas/pendentes-aprovacao'));
    expect(res.status).toBe(403);
    expect(db.prisma.assignment.findMany).not.toHaveBeenCalled();
  });

  it('/api/escalas/pendentes-aprovacao: pastor sem igreja mas com churchId no perfil continua negado', async () => {
    logar({ ...pastorSemIgreja, churchId: 'igreja-x' }, null);
    const res = await pendentes(new Request('http://localhost/api/escalas/pendentes-aprovacao'));
    expect(res.status).toBe(403);
    expect(db.prisma.assignment.findMany).not.toHaveBeenCalled();
  });

  it('/api/escalas/pendentes-aprovacao: pastor com igreja consulta filtrando pela igreja', async () => {
    logar(pastorComIgreja, { id: 'igreja-a' });
    const res = await pendentes(new Request('http://localhost/api/escalas/pendentes-aprovacao'));
    expect(res.status).toBe(200);
    const where = vi.mocked(db.prisma.assignment.findMany).mock.calls[0][0]!.where as { slot: unknown };
    expect(where.slot).toEqual({ department: { churchId: 'igreja-a' } });
  });

  it('/api/relatorios/participacao: pastor sem igreja recebe 403 e nada é consultado', async () => {
    logar(pastorSemIgreja, null);
    const res = await participacao(new Request('http://localhost/api/relatorios/participacao'));
    expect(res.status).toBe(403);
    expect(db.getDepartmentParticipationReport).not.toHaveBeenCalled();
  });

  it('/api/relatorios/historico-escalas: pastor sem igreja recebe 403 e nada é consultado', async () => {
    logar(pastorSemIgreja, null);
    const res = await historicoApi(new Request('http://localhost/api/relatorios/historico-escalas'));
    expect(res.status).toBe(403);
    expect(db.getScheduleHistory).not.toHaveBeenCalled();
  });

  it('/historico: pastor sem igreja é redirecionado e nada é consultado', async () => {
    logar(pastorSemIgreja, null);
    await expect(HistoricoPage()).rejects.toThrow('REDIRECT:/');
    expect(db.getScheduleHistory).not.toHaveBeenCalled();
    expect(db.getDepartmentParticipationReport).not.toHaveBeenCalled();
  });
});

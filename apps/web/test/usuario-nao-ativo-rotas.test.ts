import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * Conta que não está ACTIVE (PENDING, INACTIVE, REJECTED) não executa ações de escala, mesmo com
 * papel alto (ADMIN_MASTER) ou vínculo de gestor. Cobre as rotas reais de atribuir e de aprovar
 * escala preliminar com `can()` verdadeiro; só Prisma, sessão e notificações são simulados.
 * (A derrubada da sessão em si, por status, está em session-status-revalidation.test.ts.)
 */
vi.mock('../src/lib/auth-service', () => ({ getSession: vi.fn(), getCurrentUserContext: vi.fn() }));
vi.mock('../src/services/notifications/event-notifications', () => ({
  runAfterResponse: vi.fn(),
  notifyAssignmentScheduled: vi.fn(),
  notifyAssignmentsApproved: vi.fn(),
}));
vi.mock('@revezo/db', () => ({
  prisma: {
    programSlot: {
      findUnique: vi.fn().mockResolvedValue({ departmentId: 'dept-a', program: { churchId: 'igreja-1' } }),
    },
    assignment: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'asg-1', slot: { departmentId: 'dept-a', department: { id: 'dept-a', name: 'Louvor', churchId: 'igreja-1' } } },
      ]),
    },
  },
  assignMemberWithLock: vi.fn().mockResolvedValue({ id: 'asg-novo' }),
  approveScheduleAssignmentsWithAudit: vi.fn().mockResolvedValue({ assignments: [] }),
  adjustAndApproveScheduleAssignmentWithAudit: vi.fn(),
  rejectScheduleAssignmentsWithAudit: vi.fn(),
}));

import * as authService from '../src/lib/auth-service';
import { assignMemberWithLock, approveScheduleAssignmentsWithAudit } from '@revezo/db';
import { POST as atribuir } from '../src/app/api/escalas/atribuir/route';
import { POST as aprovar } from '../src/app/api/escalas/aprovar/route';

type Status = 'ACTIVE' | 'PENDING' | 'INACTIVE' | 'REJECTED';

function contexto(status: Status, globalRole: 'ADMIN_MASTER' | 'USER') {
  return {
    id: 'u-ator',
    globalRole,
    status,
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-a', role: 'MANAGER' }],
    pastorChurchIds: [],
  };
}

function entrar(status: Status, globalRole: 'ADMIN_MASTER' | 'USER') {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: 'u-ator', globalRole, status } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(contexto(status, globalRole) as never);
}

const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const reqAtribuir = () => post('/api/escalas/atribuir', { slotId: 'slot-1', userId: 'alvo' });
const reqAprovar = () => post('/api/escalas/aprovar', { assignmentIds: ['asg-1'] });

describe('usuário não ACTIVE é barrado nas rotas de escala', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['PENDING', 'INACTIVE', 'REJECTED'] as const)(
    'atribuir: %s recebe 403 e nada é gravado (mesmo ADMIN_MASTER ou gestor do departamento)',
    async (status) => {
      for (const papel of ['ADMIN_MASTER', 'USER'] as const) {
        entrar(status, papel);
        const res = await atribuir(reqAtribuir());
        expect(res.status).toBe(403);
      }
      expect(assignMemberWithLock).not.toHaveBeenCalled();
    },
  );

  it.each(['PENDING', 'INACTIVE', 'REJECTED'] as const)(
    'aprovar escala: %s recebe 403 e nada é aprovado (mesmo ADMIN_MASTER ou gestor do departamento)',
    async (status) => {
      for (const papel of ['ADMIN_MASTER', 'USER'] as const) {
        entrar(status, papel);
        const res = await aprovar(reqAprovar());
        expect(res.status).toBe(403);
      }
      expect(approveScheduleAssignmentsWithAudit).not.toHaveBeenCalled();
    },
  );

  it('sem sessão/contexto (conta derrubada pelo getSession) as duas rotas respondem 401', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    vi.mocked(authService.getCurrentUserContext).mockResolvedValue(null as never);
    expect((await atribuir(reqAtribuir())).status).toBe(401);
    expect((await aprovar(reqAprovar())).status).toBe(401);
    expect(assignMemberWithLock).not.toHaveBeenCalled();
    expect(approveScheduleAssignmentsWithAudit).not.toHaveBeenCalled();
  });

  it('controle positivo: o mesmo gestor ACTIVE consegue atribuir e aprovar', async () => {
    entrar('ACTIVE', 'USER');
    expect((await atribuir(reqAtribuir())).status).toBe(200);
    expect((await aprovar(reqAprovar())).status).toBe(200);
    expect(assignMemberWithLock).toHaveBeenCalledTimes(1);
    expect(approveScheduleAssignmentsWithAudit).toHaveBeenCalledTimes(1);
  });
});

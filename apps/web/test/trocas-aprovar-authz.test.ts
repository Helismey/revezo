import { describe, expect, it, vi, beforeEach } from 'vitest';
import { prisma } from '@revezo/db';
import { POST } from '../src/app/api/trocas/aprovar/route';
import * as authService from '../src/lib/auth-service';

/**
 * Q-17/M-06: a aprovação de troca passa por can(user, 'swap:approve', { churchId, departmentId }).
 * Fluxo real da rota + função de banco; apenas o Prisma e a sessão são simulados.
 */
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
}));
vi.mock('../src/services/notifications/swap-and-sub-notifications', () => ({
  notifySwapApproved: vi.fn().mockResolvedValue(undefined),
}));

const SWAP_ID = 'swap-1';

const swapDoDeptoA = {
  id: SWAP_ID,
  status: 'PENDING_MANAGER',
  requesterId: 'req',
  targetUserId: 'alvo',
  targetAssignmentId: null,
  assignment: { slot: { departmentId: 'dept-a', department: { churchId: 'igreja-1' } } },
};

const usuarios: Record<string, any> = {
  gestorDepto: { id: 'u-g1', globalRole: 'USER', status: 'ACTIVE', churchId: 'igreja-1', memberships: [{ departmentId: 'dept-a', role: 'MANAGER' }], pastorChurches: [] },
  gestorOutroDepto: { id: 'u-g2', globalRole: 'USER', status: 'ACTIVE', churchId: 'igreja-1', memberships: [{ departmentId: 'dept-b', role: 'MANAGER' }], pastorChurches: [] },
  pastorDaIgreja: { id: 'u-p1', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, memberships: [], pastorChurches: [{ churchId: 'igreja-1' }] },
  pastorOutraIgreja: { id: 'u-p2', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, memberships: [], pastorChurches: [{ churchId: 'igreja-2' }] },
  anciaoSemIgreja: { id: 'u-e1', globalRole: 'ELDER', status: 'ACTIVE', churchId: null, memberships: [], pastorChurches: [] },
  membro: { id: 'u-m', globalRole: 'USER', status: 'ACTIVE', churchId: 'igreja-1', memberships: [{ departmentId: 'dept-a', role: 'MEMBER' }], pastorChurches: [] },
};

const mockTx = {
  swapRequest: { findUnique: vi.fn(), update: vi.fn() },
  user: { findUnique: vi.fn() },
  auditLog: { create: vi.fn() },
};

function req() {
  return new Request('http://localhost/api/trocas/aprovar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ swapRequestId: SWAP_ID, action: 'REJECT', notes: 'ok' }),
  });
}

function loginAs(key: string | null) {
  if (!key) {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    vi.mocked(authService.getCurrentUserContext).mockResolvedValue(null as never);
    return;
  }
  const u = usuarios[key];
  vi.mocked(authService.getSession).mockResolvedValue({ userId: u.id, globalRole: u.globalRole, status: u.status } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue({ id: u.id } as never);
  mockTx.user.findUnique.mockResolvedValue(u);
}

describe('POST /api/trocas/aprovar — autorização por can() com escopo de igreja/departamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => cb(mockTx));
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({} as never);
    mockTx.swapRequest.findUnique.mockResolvedValue(swapDoDeptoA);
    mockTx.swapRequest.update.mockResolvedValue({ id: SWAP_ID, status: 'REJECTED' });
  });

  it('não autenticado: 401 e nenhuma consulta ao pedido', async () => {
    loginAs(null);
    const res = await POST(req());
    expect(res.status).toBe(401);
    expect(mockTx.swapRequest.findUnique).not.toHaveBeenCalled();
  });

  it.each(['gestorDepto', 'pastorDaIgreja'])('%s: permitido', async (quem) => {
    loginAs(quem);
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(mockTx.swapRequest.update).toHaveBeenCalledTimes(1);
  });

  it.each(['gestorOutroDepto', 'pastorOutraIgreja', 'anciaoSemIgreja', 'membro'])(
    '%s: 403, sem alterar a troca e com auditoria DENIED',
    async (quem) => {
      loginAs(quem);
      const res = await POST(req());
      expect(res.status).toBe(403);
      expect(mockTx.swapRequest.update).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
      const data = (prisma.auditLog.create as any).mock.calls[0][0].data;
      expect(data).toMatchObject({
        action: 'SWAP_REQUEST_REVIEW_DENIED',
        result: 'DENIED',
        actorId: usuarios[quem].id,
        targetId: SWAP_ID,
      });
    }
  );

  it('departamento sem igreja: Pastor/Ancião negados (fail closed); gestor do depto permitido', async () => {
    mockTx.swapRequest.findUnique.mockResolvedValue({
      ...swapDoDeptoA,
      assignment: { slot: { departmentId: 'dept-a', department: { churchId: null } } },
    });
    loginAs('pastorDaIgreja');
    expect((await POST(req())).status).toBe(403);
    loginAs('anciaoSemIgreja');
    expect((await POST(req())).status).toBe(403);
    loginAs('gestorDepto');
    expect((await POST(req())).status).toBe(200);
  });

  it('não vaza existência: pedido inexistente e pedido sem permissão têm a mesma resposta', async () => {
    loginAs('membro');
    const proibido = await POST(req());
    const corpoProibido = await proibido.json();

    mockTx.swapRequest.findUnique.mockResolvedValue(null);
    const inexistente = await POST(req());
    const corpoInexistente = await inexistente.json();

    expect(inexistente.status).toBe(proibido.status);
    expect(corpoInexistente).toEqual(corpoProibido);
  });

  it('não vaza o status do pedido a quem não tem permissão', async () => {
    mockTx.swapRequest.findUnique.mockResolvedValue({ ...swapDoDeptoA, status: 'APPROVED' });
    loginAs('membro');
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain('APPROVED');
  });

  it('usuário revisor inexistente/inativo no banco: 403', async () => {
    loginAs('gestorDepto');
    mockTx.user.findUnique.mockResolvedValue({ ...usuarios.gestorDepto, status: 'INACTIVE' });
    expect((await POST(req())).status).toBe(403);
    mockTx.user.findUnique.mockResolvedValue(null);
    expect((await POST(req())).status).toBe(403);
  });
});

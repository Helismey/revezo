import { describe, expect, it, vi, beforeEach } from 'vitest';
import { prisma } from '@revezo/db';
import { POST as aprovar } from '../src/app/api/aprovacoes/aprovar/route';
import { POST as rejeitar } from '../src/app/api/aprovacoes/rejeitar/route';
import { POST as vincularAnciao } from '../src/app/api/membros/vincular-anciao/route';
import * as authService from '../src/lib/auth-service';

/**
 * S9/S10: aprovar/rejeitar exigem cadastro PENDING, valida funções contra o departamento e não
 * rebaixa vínculos; vincular-anciao valida o alvo (ACTIVE e nível <= ANCIÃO) e não reativa contas.
 * Fluxo real das rotas e de can(); só Prisma e a sessão são simulados.
 */
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
}));
vi.mock('../src/services/notifications/swap-and-sub-notifications', () => ({
  notifyRegistrationApproved: vi.fn().mockResolvedValue(undefined),
  notifyRegistrationRejected: vi.fn().mockResolvedValue(undefined),
}));

type Ctx = {
  id: string;
  globalRole: 'ADMIN_MASTER' | 'PASTOR' | 'ELDER' | 'USER';
  status: 'ACTIVE';
  churchId: string | null;
  pastorChurchIds: string[];
  departmentMemberships: { departmentId: string; role: 'MANAGER' | 'MEMBER' }[];
};

const atores: Record<string, Ctx> = {
  admin: { id: 'a', globalRole: 'ADMIN_MASTER', status: 'ACTIVE', churchId: null, pastorChurchIds: [], departmentMemberships: [] },
  pastor: { id: 'p', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: ['ig-1'], departmentMemberships: [] },
  pastorOutra: { id: 'p2', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: ['ig-2'], departmentMemberships: [] },
  anciao: { id: 'e', globalRole: 'ELDER', status: 'ACTIVE', churchId: 'ig-1', pastorChurchIds: [], departmentMemberships: [] },
  gestor: { id: 'g', globalRole: 'USER', status: 'ACTIVE', churchId: 'ig-1', pastorChurchIds: [], departmentMemberships: [{ departmentId: 'dep-a', role: 'MANAGER' }] },
  gestorOutroDepto: { id: 'g2', globalRole: 'USER', status: 'ACTIVE', churchId: 'ig-1', pastorChurchIds: [], departmentMemberships: [{ departmentId: 'dep-z', role: 'MANAGER' }] },
  membro: { id: 'm', globalRole: 'USER', status: 'ACTIVE', churchId: 'ig-1', pastorChurchIds: [], departmentMemberships: [{ departmentId: 'dep-a', role: 'MEMBER' }] },
};

function loginAs(key: string) {
  const u = atores[key];
  vi.mocked(authService.getSession).mockResolvedValue({ userId: u.id } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(u as never);
}

const pendente = { id: 'alvo', status: 'PENDING', globalRole: 'USER', churchId: 'ig-1', name: 'Alvo', email: 'a@x.com' };
const dep = { id: 'dep-a', churchId: 'ig-1' };

const tx = {
  user: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
  departmentMember: { upsert: vi.fn() },
  memberFunction: { upsert: vi.fn() },
  auditLog: { create: vi.fn() },
};

function post(body: unknown) {
  return new Request('http://localhost/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => cb(tx));
  vi.spyOn(prisma.department, 'findUnique').mockResolvedValue(dep as never);
  vi.spyOn(prisma.departmentFunction, 'findMany').mockResolvedValue([{ id: 'f1' }] as never);
  tx.user.updateMany.mockResolvedValue({ count: 1 });
  tx.departmentMember.upsert.mockResolvedValue({ id: 'mem-1' });
});

describe('POST /api/aprovacoes/aprovar (S9)', () => {
  const body = { userId: 'alvo', departmentId: 'dep-a', functionIds: ['f1'] };

  it.each(['REJECTED', 'INACTIVE', 'ACTIVE'])('alvo %s: 409, sem escrita (não reativa nem rebaixa)', async (status) => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status } as never);
    const res = await aprovar(post(body));
    expect(res.status).toBe(409);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
    expect(tx.departmentMember.upsert).not.toHaveBeenCalled();
  });

  it('alvo PENDING: aprova com updateMany condicional e sem alterar o papel de vínculo existente', async () => {
    loginAs('gestor');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    const res = await aprovar(post(body));
    expect(res.status).toBe(200);
    expect(tx.user.updateMany.mock.calls[0][0].where).toEqual({ id: 'alvo', status: 'PENDING' });
    expect(tx.departmentMember.upsert.mock.calls[0][0].update).toEqual({});
  });

  it('corrida: outro aprovador já mudou o status => 409', async () => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    const res = await aprovar(post(body));
    expect(res.status).toBe(409);
    expect(tx.departmentMember.upsert).not.toHaveBeenCalled();
  });

  it('função de outro departamento: 400 e nenhuma escrita', async () => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    vi.spyOn(prisma.departmentFunction, 'findMany').mockResolvedValue([] as never);
    const res = await aprovar(post(body));
    expect(res.status).toBe(400);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('departamento de outra congregação: 400', async () => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    vi.spyOn(prisma.department, 'findUnique').mockResolvedValue({ id: 'dep-a', churchId: 'ig-2' } as never);
    const res = await aprovar(post(body));
    expect(res.status).toBe(400);
  });

  it.each([
    ['admin', 200],
    ['pastor', 200],
    ['anciao', 200],
    ['gestor', 200],
    ['pastorOutra', 403],
    ['gestorOutroDepto', 403],
    ['membro', 403],
  ])('matriz por perfil: %s => %i', async (quem, esperado) => {
    loginAs(quem);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    const res = await aprovar(post(body));
    expect(res.status).toBe(esperado);
  });
});

describe('POST /api/aprovacoes/rejeitar (S9)', () => {
  const body = { userId: 'alvo', reason: 'x' };

  it.each(['ACTIVE', 'INACTIVE', 'REJECTED'])('alvo %s: 409 e nenhuma alteração', async (status) => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status } as never);
    const res = await rejeitar(post(body));
    expect(res.status).toBe(409);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('alvo PENDING: updateMany condicional em PENDING', async () => {
    loginAs('gestor');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    const res = await rejeitar(post(body));
    expect(res.status).toBe(200);
    expect(tx.user.updateMany.mock.calls[0][0].where).toEqual({ id: 'alvo', status: 'PENDING' });
  });

  it('corrida: status mudou entre leitura e escrita => 409', async () => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    expect((await rejeitar(post(body))).status).toBe(409);
  });

  it('cadastro sem congregação: só ADMIN_MASTER rejeita', async () => {
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, churchId: null } as never);
    loginAs('gestor');
    expect((await rejeitar(post(body))).status).toBe(403);
    loginAs('anciao');
    expect((await rejeitar(post(body))).status).toBe(403);
    loginAs('admin');
    expect((await rejeitar(post(body))).status).toBe(200);
  });

  it.each([
    ['admin', 200],
    ['pastor', 200],
    ['anciao', 200],
    ['gestor', 200],
    ['pastorOutra', 403],
    ['membro', 403],
  ])('matriz por perfil: %s => %i', async (quem, esperado) => {
    loginAs(quem);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(pendente as never);
    const res = await rejeitar(post(body));
    expect(res.status).toBe(esperado);
  });
});

describe('POST /api/membros/vincular-anciao (S10)', () => {
  const body = { userId: 'alvo', churchId: 'ig-1' };

  beforeEach(() => {
    vi.spyOn(prisma.church, 'findUnique').mockResolvedValue({ id: 'ig-1', name: 'Sede', active: true } as never);
    tx.user.findUniqueOrThrow.mockResolvedValue({ id: 'alvo', name: 'Alvo' });
  });

  it.each(['ADMIN_MASTER', 'PASTOR'])('alvo %s: 403 e nenhuma escrita (não rebaixa)', async (role) => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status: 'ACTIVE', globalRole: role } as never);
    const res = await vincularAnciao(post(body));
    expect(res.status).toBe(403);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'REJECTED', 'INACTIVE'])('alvo %s: 409 (não reativa)', async (status) => {
    loginAs('admin');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status, globalRole: 'USER' } as never);
    const res = await vincularAnciao(post(body));
    expect(res.status).toBe(409);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it.each(['USER', 'ELDER'])('alvo ACTIVE %s: promove sem tocar em status', async (role) => {
    loginAs('pastor');
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status: 'ACTIVE', globalRole: role } as never);
    const res = await vincularAnciao(post(body));
    expect(res.status).toBe(200);
    const call = tx.user.updateMany.mock.calls[0][0];
    expect(call.where.status).toBe('ACTIVE');
    expect(call.data.status).toBeUndefined();
  });

  it.each([
    ['admin', 200],
    ['pastor', 200],
    ['pastorOutra', 403],
    ['anciao', 403],
    ['gestor', 403],
    ['membro', 403],
  ])('matriz por perfil: %s => %i', async (quem, esperado) => {
    loginAs(quem);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ ...pendente, status: 'ACTIVE', globalRole: 'USER' } as never);
    expect((await vincularAnciao(post(body))).status).toBe(esperado);
  });
});

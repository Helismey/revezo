import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PUT as atualizarMembro } from '../src/app/api/membros/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

const mocks = vi.hoisted(() => ({
  departamentos: [
    { id: 'dept-louvor', churchId: 'igreja-1' },
    { id: 'dept-midia', churchId: 'igreja-1' },
    { id: 'dept-outra', churchId: 'igreja-2' },
  ],
}));

vi.mock('@revezo/db', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    department: {
      findMany: vi.fn(async ({ where }: any) => mocks.departamentos.filter((d) => where.id.in.includes(d.id))),
    },
  },
  createMemberWithAudit: vi.fn(),
  adminUpdateMemberWithAudit: vi.fn().mockResolvedValue({
    user: { id: 'alvo', name: 'Alvo', email: 'alvo@x.com', globalRole: 'USER', status: 'ACTIVE' },
    reprocessedAssignmentsCount: 0,
  }),
}));

const ativo = { status: 'ACTIVE' };
const perfis = {
  admin: { ...ativo, id: 'u-admin', globalRole: 'ADMIN_MASTER', departmentMemberships: [] },
  pastor: { ...ativo, id: 'u-pastor', globalRole: 'PASTOR', pastorChurchIds: ['igreja-1'], departmentMemberships: [] },
  anciao: { ...ativo, id: 'u-elder', globalRole: 'ELDER', churchId: 'igreja-1', departmentMemberships: [] },
  gestorDoDept: {
    ...ativo,
    id: 'u-gestor',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
  },
  gestorDeOutroDept: {
    ...ativo,
    id: 'u-gestor-b',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-midia', role: 'MANAGER' }],
  },
  membro: {
    ...ativo,
    id: 'u-membro',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
  },
} as const;
type Nome = keyof typeof perfis;
type PapelAlvo = 'USER' | 'ELDER' | 'PASTOR' | 'ADMIN_MASTER';

function autenticar(nome: Nome) {
  const ctx = perfis[nome];
  vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: ctx.id } as any);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
}

function alvo(globalRole: PapelAlvo, rolesNosDepts: Record<string, 'MANAGER' | 'MEMBER'> = { 'dept-louvor': 'MEMBER' }) {
  vi.mocked(db.prisma.user.findUnique).mockResolvedValue({
    id: 'alvo',
    globalRole,
    churchId: globalRole === 'ADMIN_MASTER' ? null : 'igreja-1',
    email: 'alvo@x.com',
    memberships: Object.entries(rolesNosDepts).map(([departmentId, role]) => ({ departmentId, role })),
  } as any);
}

const put = (body: Record<string, unknown>) =>
  atualizarMembro(new Request('http://x/api/membros', { method: 'PUT', body: JSON.stringify({ userId: 'alvo', ...body }) }));

describe('S6: PUT /api/membros aplica hierarquia sobre o alvo e escopo por departamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('hierarquia (alterar nome / e-mail / status) por perfil x nível do alvo', () => {
    const matriz: Record<Nome, Record<PapelAlvo, number>> = {
      admin: { USER: 200, ELDER: 200, PASTOR: 200, ADMIN_MASTER: 200 },
      pastor: { USER: 200, ELDER: 200, PASTOR: 200, ADMIN_MASTER: 403 },
      anciao: { USER: 200, ELDER: 403, PASTOR: 403, ADMIN_MASTER: 403 },
      gestorDoDept: { USER: 200, ELDER: 403, PASTOR: 403, ADMIN_MASTER: 403 },
      gestorDeOutroDept: { USER: 403, ELDER: 403, PASTOR: 403, ADMIN_MASTER: 403 },
      membro: { USER: 403, ELDER: 403, PASTOR: 403, ADMIN_MASTER: 403 },
    };

    for (const nome of Object.keys(matriz) as Nome[]) {
      for (const papel of ['USER', 'ELDER', 'PASTOR', 'ADMIN_MASTER'] as PapelAlvo[]) {
        const esperado = matriz[nome][papel];

        it(`${nome} alterando nome/e-mail/status de ${papel} => ${esperado}`, async () => {
          autenticar(nome);
          alvo(papel);
          const res = await put({ name: 'Novo Nome', email: 'novo@x.com', status: 'INACTIVE' });
          expect(res.status).toBe(esperado);
          if (esperado === 403) expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
          else expect(db.adminUpdateMemberWithAudit).toHaveBeenCalledTimes(1);
        });
      }
    }

    it('usuário edita o próprio cadastro (sem mudar papel) mesmo sendo do mesmo nível', async () => {
      vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: 'u-elder' } as any);
      vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(perfis.anciao as any);
      vi.mocked(db.prisma.user.findUnique).mockResolvedValue({
        id: 'u-elder',
        globalRole: 'ELDER',
        churchId: 'igreja-1',
        email: 'e@x.com',
        memberships: [],
      } as any);
      const res = await atualizarMembro(
        new Request('http://x/api/membros', { method: 'PUT', body: JSON.stringify({ userId: 'u-elder', name: 'Ancião Novo' }) })
      );
      expect(res.status).toBe(200);
    });
  });

  describe('departmentUpdates: cada departamento validado com can() e igreja', () => {
    const casos: { nome: string; update: Record<string, unknown>; alvoRoles?: Record<string, 'MANAGER' | 'MEMBER'>; esperado: Partial<Record<Nome, number>> }[] = [
      {
        nome: 'ADD no departamento do próprio gestor como MEMBER',
        update: { departmentId: 'dept-louvor', action: 'ADD', role: 'MEMBER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 200 },
      },
      {
        nome: 'ADD em departamento FORA do escopo do gestor',
        update: { departmentId: 'dept-midia', action: 'ADD', role: 'MEMBER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'REMOVE de departamento FORA do escopo do gestor',
        update: { departmentId: 'dept-midia', action: 'REMOVE' },
        alvoRoles: { 'dept-louvor': 'MEMBER', 'dept-midia': 'MEMBER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'UPDATE de funções em departamento FORA do escopo do gestor',
        update: { departmentId: 'dept-midia', action: 'UPDATE', functionIds: [] },
        alvoRoles: { 'dept-louvor': 'MEMBER', 'dept-midia': 'MEMBER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'ADD como MANAGER (nomear gestor exige manager:assign)',
        update: { departmentId: 'dept-louvor', action: 'ADD', role: 'MANAGER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'UPDATE promovendo MEMBER a MANAGER',
        update: { departmentId: 'dept-louvor', action: 'UPDATE', role: 'MANAGER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'UPDATE rebaixando MANAGER a MEMBER',
        update: { departmentId: 'dept-louvor', action: 'UPDATE', role: 'MEMBER' },
        alvoRoles: { 'dept-louvor': 'MANAGER' },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 403 },
      },
      {
        nome: 'UPDATE de funções no próprio departamento sem mudar o papel',
        update: { departmentId: 'dept-louvor', action: 'UPDATE', functionIds: [] },
        esperado: { admin: 200, pastor: 200, anciao: 200, gestorDoDept: 200 },
      },
    ];

    for (const c of casos) {
      for (const [nome, status] of Object.entries(c.esperado) as [Nome, number][]) {
        it(`${c.nome}: ${nome} => ${status}`, async () => {
          autenticar(nome);
          alvo('USER', c.alvoRoles);
          const res = await put({ departmentUpdates: [c.update] });
          expect(res.status).toBe(status);
          if (status === 403) expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
        });
      }
    }

    it('gestor de outro departamento e membro comum são negados antes de qualquer alteração', async () => {
      for (const nome of ['gestorDeOutroDept', 'membro'] as Nome[]) {
        autenticar(nome);
        alvo('USER');
        const res = await put({ departmentUpdates: [{ departmentId: 'dept-louvor', action: 'ADD', role: 'MEMBER' }] });
        expect(res.status, nome).toBe(403);
      }
      expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
    });

    it('departamento de outra congregação é recusado, inclusive para ADMIN_MASTER e Pastor', async () => {
      for (const nome of ['admin', 'pastor', 'anciao'] as Nome[]) {
        autenticar(nome);
        alvo('USER');
        const res = await put({ departmentUpdates: [{ departmentId: 'dept-outra', action: 'ADD', role: 'MEMBER' }] });
        expect(res.status, nome).toBe(403);
      }
      expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
    });

    it('departamento inexistente é recusado (400)', async () => {
      autenticar('admin');
      alvo('USER');
      const res = await put({ departmentUpdates: [{ departmentId: 'dept-fantasma', action: 'ADD' }] });
      expect(res.status).toBe(400);
      expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
    });

    it('um único item fora do escopo derruba o pedido inteiro (nada é aplicado)', async () => {
      autenticar('gestorDoDept');
      alvo('USER');
      const res = await put({
        name: 'Nome Válido',
        departmentUpdates: [
          { departmentId: 'dept-louvor', action: 'ADD', role: 'MEMBER' },
          { departmentId: 'dept-midia', action: 'ADD', role: 'MEMBER' },
        ],
      });
      expect(res.status).toBe(403);
      expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
    });
  });
});

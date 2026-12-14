import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DELETE as desvincular } from '../src/app/api/departamentos/membros/route';
import { PUT as atualizarMembro } from '../src/app/api/membros/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

vi.mock('@revezo/db', () => ({
  prisma: {
    department: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === 'dept-louvor' || where.id === 'dept-midia' ? { churchId: 'igreja-1' } : null
      ),
      findMany: vi.fn(async ({ where }: any) =>
        ['dept-louvor', 'dept-midia']
          .filter((id) => where.id.in.includes(id))
          .map((id) => ({ id, churchId: 'igreja-1' }))
      ),
    },
    user: { findUnique: vi.fn() },
    departmentMember: { findUnique: vi.fn() },
  },
  removeDepartmentMemberWithAudit: vi.fn().mockResolvedValue({ reprocessedCount: 0, substitutedCount: 0, openedSlotsCount: 0 }),
  addDepartmentMemberWithAudit: vi.fn(),
  updateDepartmentMemberWithAudit: vi.fn(),
  createMemberWithAudit: vi.fn(),
  adminUpdateMemberWithAudit: vi.fn().mockResolvedValue({
    user: { id: 'alvo', name: 'Alvo', email: 'a@x.com', globalRole: 'USER', status: 'ACTIVE' },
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
const todos = Object.keys(perfis) as Nome[];

function autenticar(nome: Nome) {
  const ctx = perfis[nome];
  vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: ctx.id } as any);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
}

const esperadoRemoverGestor: Record<Nome, number> = {
  admin: 200,
  pastor: 200,
  anciao: 200,
  gestorDoDept: 403,
  gestorDeOutroDept: 403,
  membro: 403,
};
const esperadoRemoverMember: Record<Nome, number> = {
  admin: 200,
  pastor: 200,
  anciao: 200,
  gestorDoDept: 200,
  gestorDeOutroDept: 403,
  membro: 403,
};

describe('Remoção de gestor de departamento exige manager:assign (matriz por perfil)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('DELETE /api/departamentos/membros', () => {
    const del = (userId = 'u-alvo') =>
      desvincular(
        new Request('http://x/api/departamentos/membros', {
          method: 'DELETE',
          body: JSON.stringify({ departmentId: 'dept-louvor', userId }),
        })
      );
    const papelAtual = (role: 'MANAGER' | 'MEMBER' | null) =>
      vi.mocked(db.prisma.departmentMember.findUnique).mockResolvedValue(role ? ({ role } as any) : null);

    for (const nome of todos) {
      it(`${nome}: remover GESTOR => ${esperadoRemoverGestor[nome]}`, async () => {
        autenticar(nome);
        papelAtual('MANAGER');
        const res = await del();
        expect(res.status).toBe(esperadoRemoverGestor[nome]);
        if (esperadoRemoverGestor[nome] === 403) expect(db.removeDepartmentMemberWithAudit).not.toHaveBeenCalled();
      });

      it(`${nome}: remover MEMBER => ${esperadoRemoverMember[nome]}`, async () => {
        autenticar(nome);
        papelAtual('MEMBER');
        const res = await del();
        expect(res.status).toBe(esperadoRemoverMember[nome]);
      });
    }

    it('gestor não pode se auto-remover como gestor', async () => {
      autenticar('gestorDoDept');
      papelAtual('MANAGER');
      const res = await del('u-gestor');
      expect(res.status).toBe(403);
      expect(db.removeDepartmentMemberWithAudit).not.toHaveBeenCalled();
    });

    it('passa o papel do ator à transação (defesa em profundidade)', async () => {
      autenticar('anciao');
      papelAtual('MANAGER');
      await del();
      expect(db.removeDepartmentMemberWithAudit).toHaveBeenCalledWith(
        expect.objectContaining({ actorRole: 'ELDER' })
      );
    });
  });

  describe('PUT /api/membros com departmentUpdates REMOVE', () => {
    function alvo(role: 'MANAGER' | 'MEMBER') {
      vi.mocked(db.prisma.user.findUnique).mockResolvedValue({
        id: 'alvo',
        globalRole: 'USER',
        churchId: 'igreja-1',
        email: 'a@x.com',
        memberships: [{ departmentId: 'dept-louvor', role }],
      } as any);
    }
    const put = () =>
      atualizarMembro(
        new Request('http://x/api/membros', {
          method: 'PUT',
          body: JSON.stringify({ userId: 'alvo', departmentUpdates: [{ departmentId: 'dept-louvor', action: 'REMOVE' }] }),
        })
      );

    for (const nome of todos) {
      it(`${nome}: REMOVE de GESTOR => ${esperadoRemoverGestor[nome]}`, async () => {
        autenticar(nome);
        alvo('MANAGER');
        const res = await put();
        expect(res.status).toBe(esperadoRemoverGestor[nome]);
        if (esperadoRemoverGestor[nome] === 403) expect(db.adminUpdateMemberWithAudit).not.toHaveBeenCalled();
      });

      it(`${nome}: REMOVE de MEMBER => ${esperadoRemoverMember[nome]}`, async () => {
        autenticar(nome);
        alvo('MEMBER');
        const res = await put();
        expect(res.status).toBe(esperadoRemoverMember[nome]);
      });
    }
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { POST as adicionar, PUT as atualizar } from '../src/app/api/departamentos/membros/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

vi.mock('@revezo/db', () => ({
  prisma: {
    department: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === 'dept-louvor' || where.id === 'dept-midia' ? { churchId: 'igreja-1' } : null
      ),
    },
    user: { findUnique: vi.fn().mockResolvedValue({ churchId: 'igreja-1' }) },
    departmentMember: { findUnique: vi.fn() },
  },
  addDepartmentMemberWithAudit: vi.fn().mockResolvedValue({ id: 'mem-1' }),
  updateDepartmentMemberWithAudit: vi.fn().mockResolvedValue({ success: true }),
  removeDepartmentMemberWithAudit: vi.fn(),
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

function autenticar(nome: Nome) {
  const ctx = perfis[nome];
  vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: ctx.id } as any);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
}

function req(method: 'POST' | 'PUT', body: unknown) {
  return new Request('http://x/api/departamentos/membros', { method, body: JSON.stringify(body) });
}

function papelAtual(role: 'MANAGER' | 'MEMBER' | null) {
  vi.mocked(db.prisma.departmentMember.findUnique).mockResolvedValue(role ? ({ role } as any) : null);
}

const todos: Nome[] = ['admin', 'pastor', 'anciao', 'gestorDoDept', 'gestorDeOutroDept', 'membro'];

describe('S5: papel MANAGER em departamentos exige manager:assign (matriz por perfil)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('POST adicionar', () => {
    const corpo = (role: 'MANAGER' | 'MEMBER') => ({ departmentId: 'dept-louvor', userId: 'u-alvo', role });

    const esperadoManager: Record<Nome, number> = {
      admin: 200,
      pastor: 200,
      anciao: 200,
      gestorDoDept: 403,
      gestorDeOutroDept: 403,
      membro: 403,
    };
    const esperadoMember: Record<Nome, number> = {
      admin: 200,
      pastor: 200,
      anciao: 200,
      gestorDoDept: 200,
      gestorDeOutroDept: 403,
      membro: 403,
    };

    for (const nome of todos) {
      it(`${nome}: adicionar como MANAGER => ${esperadoManager[nome]}`, async () => {
        autenticar(nome);
        papelAtual(null);
        const res = await adicionar(req('POST', corpo('MANAGER')));
        expect(res.status).toBe(esperadoManager[nome]);
        if (esperadoManager[nome] === 403) expect(db.addDepartmentMemberWithAudit).not.toHaveBeenCalled();
      });

      it(`${nome}: adicionar como MEMBER => ${esperadoMember[nome]}`, async () => {
        autenticar(nome);
        papelAtual(null);
        const res = await adicionar(req('POST', corpo('MEMBER')));
        expect(res.status).toBe(esperadoMember[nome]);
      });
    }

    it('gestor não rebaixa um gestor existente pelo upsert do "adicionar" (papel padrão MEMBER)', async () => {
      autenticar('gestorDoDept');
      papelAtual('MANAGER');
      const res = await adicionar(req('POST', { departmentId: 'dept-louvor', userId: 'u-alvo' }));
      expect(res.status).toBe(403);
      expect(db.addDepartmentMemberWithAudit).not.toHaveBeenCalled();
    });

    it('ancião rebaixa/ajusta gestor existente normalmente', async () => {
      autenticar('anciao');
      papelAtual('MANAGER');
      const res = await adicionar(req('POST', { departmentId: 'dept-louvor', userId: 'u-alvo', role: 'MEMBER' }));
      expect(res.status).toBe(200);
    });
  });

  describe('PUT atualizar', () => {
    const corpo = (role?: 'MANAGER' | 'MEMBER') => ({
      departmentId: 'dept-louvor',
      userId: 'u-alvo',
      role,
      functionIds: [],
    });

    const promover: Record<Nome, number> = {
      admin: 200,
      pastor: 200,
      anciao: 200,
      gestorDoDept: 403,
      gestorDeOutroDept: 403,
      membro: 403,
    };

    for (const nome of todos) {
      it(`${nome}: promover MEMBER a MANAGER => ${promover[nome]}`, async () => {
        autenticar(nome);
        papelAtual('MEMBER');
        const res = await atualizar(req('PUT', corpo('MANAGER')));
        expect(res.status).toBe(promover[nome]);
        if (promover[nome] === 403) expect(db.updateDepartmentMemberWithAudit).not.toHaveBeenCalled();
      });

      it(`${nome}: rebaixar MANAGER a MEMBER => ${promover[nome]}`, async () => {
        autenticar(nome);
        papelAtual('MANAGER');
        const res = await atualizar(req('PUT', corpo('MEMBER')));
        expect(res.status).toBe(promover[nome]);
      });
    }

    it('gestor edita as funções de outro gestor sem mexer no papel (role omitido)', async () => {
      autenticar('gestorDoDept');
      papelAtual('MANAGER');
      const res = await atualizar(req('PUT', corpo(undefined)));
      expect(res.status).toBe(200);
    });

    it('gestor reenviando o mesmo papel (MANAGER -> MANAGER) não é mudança de papel', async () => {
      autenticar('gestorDoDept');
      papelAtual('MANAGER');
      const res = await atualizar(req('PUT', corpo('MANAGER')));
      expect(res.status).toBe(200);
    });

    it('gestor edita funções/papel MEMBER de voluntário comum', async () => {
      autenticar('gestorDoDept');
      papelAtual('MEMBER');
      const res = await atualizar(req('PUT', corpo('MEMBER')));
      expect(res.status).toBe(200);
    });
  });
});

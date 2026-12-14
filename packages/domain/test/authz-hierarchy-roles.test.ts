import { describe, expect, it } from 'vitest';
import {
  can,
  canChangeDepartmentRole,
  canManageUserByHierarchy,
  UserContext,
} from '../src/index.js';

const ativo = { status: 'ACTIVE' as const };

const admin: UserContext = { ...ativo, id: 'admin', globalRole: 'ADMIN_MASTER', departmentMemberships: [] };
const pastor: UserContext = {
  ...ativo,
  id: 'pastor',
  globalRole: 'PASTOR',
  pastorChurchIds: ['igreja-1'],
  departmentMemberships: [],
};
const anciao: UserContext = {
  ...ativo,
  id: 'anciao',
  globalRole: 'ELDER',
  churchId: 'igreja-1',
  departmentMemberships: [],
};
const gestor: UserContext = {
  ...ativo,
  id: 'gestor',
  globalRole: 'USER',
  churchId: 'igreja-1',
  departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
};
const gestorOutro: UserContext = {
  ...ativo,
  id: 'gestor-b',
  globalRole: 'USER',
  churchId: 'igreja-1',
  departmentMemberships: [{ departmentId: 'dept-midia', role: 'MANAGER' }],
};
const membro: UserContext = {
  ...ativo,
  id: 'membro',
  globalRole: 'USER',
  churchId: 'igreja-1',
  departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
};

describe('canManageUserByHierarchy (S6)', () => {
  const roles = ['ADMIN_MASTER', 'PASTOR', 'ELDER', 'USER'] as const;
  // linha = ator, coluna = alvo, na ordem de `roles`
  const matriz: Record<(typeof roles)[number], boolean[]> = {
    ADMIN_MASTER: [true, true, true, true],
    PASTOR: [false, true, true, true],
    ELDER: [false, false, false, true],
    USER: [false, false, false, true],
  };

  for (const ator of roles) {
    roles.forEach((alvo, i) => {
      it(`${ator} sobre ${alvo} => ${matriz[ator][i]}`, () => {
        expect(canManageUserByHierarchy(ator, alvo)).toBe(matriz[ator][i]);
      });
    });
  }

  it('o próprio usuário é sempre permitido (a Regra 11 trata a mudança de papel)', () => {
    expect(canManageUserByHierarchy('ELDER', 'ELDER', true)).toBe(true);
    expect(canManageUserByHierarchy('USER', 'USER', true)).toBe(true);
  });
});

describe('canChangeDepartmentRole (S5)', () => {
  const recurso = { departmentId: 'dept-louvor', churchId: 'igreja-1' };

  const casos: { nome: string; atual: 'MANAGER' | 'MEMBER' | null; novo?: 'MANAGER' | 'MEMBER'; esperado: Record<string, boolean> }[] = [
    {
      nome: 'novo vínculo como MANAGER',
      atual: null,
      novo: 'MANAGER',
      esperado: { admin: true, pastor: true, anciao: true, gestor: false, gestorOutro: false, membro: false },
    },
    {
      nome: 'novo vínculo como MEMBER',
      atual: null,
      novo: 'MEMBER',
      esperado: { admin: true, pastor: true, anciao: true, gestor: true, gestorOutro: true, membro: true },
    },
    {
      nome: 'MEMBER promovido a MANAGER',
      atual: 'MEMBER',
      novo: 'MANAGER',
      esperado: { admin: true, pastor: true, anciao: true, gestor: false, gestorOutro: false, membro: false },
    },
    {
      nome: 'MANAGER rebaixado a MEMBER',
      atual: 'MANAGER',
      novo: 'MEMBER',
      esperado: { admin: true, pastor: true, anciao: true, gestor: false, gestorOutro: false, membro: false },
    },
    {
      nome: 'papel inalterado (MANAGER -> MANAGER)',
      atual: 'MANAGER',
      novo: 'MANAGER',
      esperado: { admin: true, pastor: true, anciao: true, gestor: true, gestorOutro: true, membro: true },
    },
    {
      nome: 'papel não informado (só funções)',
      atual: 'MANAGER',
      novo: undefined,
      esperado: { admin: true, pastor: true, anciao: true, gestor: true, gestorOutro: true, membro: true },
    },
  ];

  const atores = { admin, pastor, anciao, gestor, gestorOutro, membro };

  for (const c of casos) {
    for (const [nome, ator] of Object.entries(atores)) {
      it(`${c.nome}: ${nome} => ${c.esperado[nome]}`, () => {
        expect(
          canChangeDepartmentRole(ator, { ...recurso, currentRole: c.atual, newRole: c.novo })
        ).toBe(c.esperado[nome]);
      });
    }
  }

  it('manager:assign continua sendo a única via de nomear gestor (gestor não tem)', () => {
    expect(can(gestor, 'manager:assign', { churchId: 'igreja-1' })).toBe(false);
    expect(can(anciao, 'manager:assign', { churchId: 'igreja-1' })).toBe(true);
  });
});

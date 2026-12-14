import { describe, expect, it } from 'vitest';
import { canRemoveDepartmentMember, UserContext } from '../src/index.js';

const ativo = { status: 'ACTIVE' as const };
const perfis: Record<string, UserContext> = {
  admin: { ...ativo, id: 'admin', globalRole: 'ADMIN_MASTER', departmentMemberships: [] },
  pastor: { ...ativo, id: 'pastor', globalRole: 'PASTOR', pastorChurchIds: ['igreja-1'], departmentMemberships: [] },
  anciao: { ...ativo, id: 'anciao', globalRole: 'ELDER', churchId: 'igreja-1', departmentMemberships: [] },
  gestorDoDept: {
    ...ativo,
    id: 'g1',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
  },
  gestorDeOutroDept: {
    ...ativo,
    id: 'g2',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-midia', role: 'MANAGER' }],
  },
  membro: {
    ...ativo,
    id: 'm',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
  },
};

const recurso = { departmentId: 'dept-louvor', churchId: 'igreja-1' };

describe('canRemoveDepartmentMember: remover gestor exige manager:assign', () => {
  const gestor: Record<string, boolean> = {
    admin: true,
    pastor: true,
    anciao: true,
    gestorDoDept: false,
    gestorDeOutroDept: false,
    membro: false,
  };
  const member: Record<string, boolean> = { ...gestor, gestorDoDept: true };

  for (const nome of Object.keys(perfis)) {
    it(`${nome}: remover MANAGER => ${gestor[nome]}`, () => {
      expect(canRemoveDepartmentMember(perfis[nome], { ...recurso, currentRole: 'MANAGER' })).toBe(gestor[nome]);
    });
    it(`${nome}: remover MEMBER => ${member[nome]}`, () => {
      expect(canRemoveDepartmentMember(perfis[nome], { ...recurso, currentRole: 'MEMBER' })).toBe(member[nome]);
    });
  }
});

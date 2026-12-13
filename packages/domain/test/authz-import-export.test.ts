import { describe, expect, it } from 'vitest';
import { can, UserContext } from '../src/index.js';

// S13: a UI de /membros usa can('member:import'|'member:export') para exibir os botões.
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

const esperado: Record<string, boolean> = {
  admin: true,
  pastor: false,
  anciao: false,
  gestorDoDept: false,
  gestorDeOutroDept: false,
  membro: false,
};

describe('S13: importar/exportar membros só para quem tem a permissão', () => {
  for (const acao of ['member:import', 'member:export'] as const) {
    for (const nome of Object.keys(perfis)) {
      it(`${nome} ${acao} => ${esperado[nome]}`, () => {
        expect(can(perfis[nome], acao, { churchId: 'igreja-1' })).toBe(esperado[nome]);
      });
    }
  }
});

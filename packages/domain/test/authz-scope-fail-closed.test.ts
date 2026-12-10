import { describe, expect, it } from 'vitest';
import {
  UserContext,
  extractUserScope,
  buildDepartmentScopeWhere,
  buildAssignmentScopeWhere,
  buildMemberScopeWhere,
} from '../src/index.js';

const DENIED = { id: '__DENIED_EMPTY__' };

function user(partial: Partial<UserContext> & Pick<UserContext, 'globalRole'>): UserContext {
  return { id: 'u1', status: 'ACTIVE', departmentMemberships: [], ...partial };
}

describe('Escopo fail closed (anti-IDOR) — scope.ts', () => {
  describe('isInChurchScope', () => {
    it('Pastor sem vínculos não tem escopo em nenhuma igreja', () => {
      const scope = extractUserScope(user({ globalRole: 'PASTOR', pastorChurchIds: [] }));
      expect(scope.isInChurchScope('igreja-a')).toBe(false);
    });

    it('Pastor só tem escopo nas igrejas vinculadas', () => {
      const scope = extractUserScope(user({ globalRole: 'PASTOR', pastorChurchIds: ['igreja-a'] }));
      expect(scope.isInChurchScope('igreja-a')).toBe(true);
      expect(scope.isInChurchScope('igreja-b')).toBe(false);
    });

    it('Ancião e USER sem churchId não têm escopo em nenhuma igreja', () => {
      expect(extractUserScope(user({ globalRole: 'ELDER', churchId: null })).isInChurchScope('igreja-a')).toBe(false);
      expect(extractUserScope(user({ globalRole: 'USER' })).isInChurchScope('igreja-a')).toBe(false);
    });

    it('ADMIN_MASTER continua global', () => {
      expect(extractUserScope(user({ globalRole: 'ADMIN_MASTER' })).isInChurchScope('qualquer')).toBe(true);
    });
  });

  describe('Pastor', () => {
    const semVinculos = user({ globalRole: 'PASTOR', pastorChurchIds: [] });
    const comVinculo = user({ globalRole: 'PASTOR', pastorChurchIds: ['igreja-a'] });

    it('sem vínculos: negado em departamentos, escalas e membros (nunca filtro vazio)', () => {
      expect(buildDepartmentScopeWhere(semVinculos, 'department:view')).toEqual(DENIED);
      expect(buildAssignmentScopeWhere(semVinculos, 'assignment:view:all')).toEqual(DENIED);
      expect(buildMemberScopeWhere(semVinculos, 'member:view')).toEqual(DENIED);
    });

    it('igreja pedida pelo cliente fora do vínculo é negada', () => {
      expect(buildDepartmentScopeWhere(comVinculo, 'department:view', 'igreja-b')).toEqual(DENIED);
      expect(buildAssignmentScopeWhere(comVinculo, 'assignment:view:all', 'igreja-b')).toEqual(DENIED);
      expect(buildMemberScopeWhere(comVinculo, 'member:view', 'igreja-b')).toEqual(DENIED);
    });

    it('igreja vinculada é aceita e sem pedido usa a lista de vínculos', () => {
      expect(buildMemberScopeWhere(comVinculo, 'member:view', 'igreja-a')).toEqual({ churchId: 'igreja-a' });
      expect(buildMemberScopeWhere(comVinculo, 'member:view')).toEqual({ churchId: { in: ['igreja-a'] } });
      expect(buildDepartmentScopeWhere(comVinculo, 'department:view')).toEqual({ churchId: { in: ['igreja-a'] } });
    });
  });

  describe('Ancião', () => {
    const semIgreja = user({ globalRole: 'ELDER', churchId: null });
    const comIgreja = user({ globalRole: 'ELDER', churchId: 'igreja-a' });

    it('sem churchId não herda a igreja informada pelo cliente', () => {
      expect(buildDepartmentScopeWhere(semIgreja, 'department:view', 'igreja-b')).toEqual(DENIED);
      expect(buildAssignmentScopeWhere(semIgreja, 'assignment:view:all', 'igreja-b')).toEqual(DENIED);
      expect(buildMemberScopeWhere(semIgreja, 'member:view', 'igreja-b')).toEqual(DENIED);
    });

    it('com churchId, igreja diferente da própria é negada', () => {
      expect(buildMemberScopeWhere(comIgreja, 'member:view', 'igreja-b')).toEqual(DENIED);
      expect(buildDepartmentScopeWhere(comIgreja, 'department:view', 'igreja-b')).toEqual(DENIED);
      expect(buildAssignmentScopeWhere(comIgreja, 'assignment:view:all', 'igreja-b')).toEqual(DENIED);
    });

    it('com churchId, usa sempre a igreja do usuário', () => {
      expect(buildMemberScopeWhere(comIgreja, 'member:view')).toEqual({ churchId: 'igreja-a' });
      expect(buildMemberScopeWhere(comIgreja, 'member:view', 'igreja-a')).toEqual({ churchId: 'igreja-a' });
      expect(buildAssignmentScopeWhere(comIgreja, 'assignment:view:all')).toEqual({
        slot: { program: { churchId: 'igreja-a' } },
      });
    });
  });

  describe('USER (visualização de departamentos)', () => {
    it('sem churchId não usa a igreja informada pelo cliente', () => {
      expect(buildDepartmentScopeWhere(user({ globalRole: 'USER' }), 'department:view', 'igreja-b')).toEqual(DENIED);
    });

    it('com churchId, só enxerga a própria igreja', () => {
      const u = user({ globalRole: 'USER', churchId: 'igreja-a' });
      expect(buildDepartmentScopeWhere(u, 'department:view')).toEqual({ churchId: 'igreja-a' });
      expect(buildDepartmentScopeWhere(u, 'department:view', 'igreja-b')).toEqual(DENIED);
    });
  });

  it('ADMIN_MASTER continua com acesso global e pode filtrar por igreja', () => {
    const admin = user({ globalRole: 'ADMIN_MASTER' });
    expect(buildMemberScopeWhere(admin, 'member:view')).toEqual({});
    expect(buildMemberScopeWhere(admin, 'member:view', 'igreja-b')).toEqual({ churchId: 'igreja-b' });
  });
});

import { UserContext, Action } from './can.js';

export interface UserScope {
  userId: string;
  globalRole: string;
  isUnrestrictedAdmin: boolean;
  canManageAllInChurch: boolean;
  churchId?: string | null;
  pastorChurchIds: string[];
  managedDepartmentIds: string[];
  allDepartmentIds: string[];
  isManagerOf(departmentId?: string | null): boolean;
  isInChurchScope(churchId?: string | null): boolean;
}

/**
 * Extrai o escopo completo de autorização do usuário autenticado.
 */
export function extractUserScope(user: UserContext | null | undefined): UserScope {
  if (!user || user.status !== 'ACTIVE') {
    return {
      userId: '',
      globalRole: 'ANONYMOUS',
      isUnrestrictedAdmin: false,
      canManageAllInChurch: false,
      pastorChurchIds: [],
      managedDepartmentIds: [],
      allDepartmentIds: [],
      isManagerOf: () => false,
      isInChurchScope: () => false,
    };
  }

  const isUnrestrictedAdmin = user.globalRole === 'ADMIN_MASTER';
  const isPastor = user.globalRole === 'PASTOR';
  const isElder = user.globalRole === 'ELDER';
  const canManageAllInChurch = isUnrestrictedAdmin || isPastor || isElder;

  const managedDepartmentIds = user.departmentMemberships
    .filter((m) => m.role === 'MANAGER')
    .map((m) => m.departmentId);

  const allDepartmentIds = user.departmentMemberships.map((m) => m.departmentId);
  const pastorChurchIds = user.pastorChurchIds || [];

  const isManagerOf = (departmentId?: string | null) => {
    if (!departmentId) return false;
    return isUnrestrictedAdmin || managedDepartmentIds.includes(departmentId);
  };

  const isInChurchScope = (targetChurchId?: string | null) => {
    if (isUnrestrictedAdmin) return true;
    if (!targetChurchId) return true;
    // Falha fechado: Pastor sem vínculos em PastorChurch não tem escopo em nenhuma igreja,
    // e usuário sem churchId (Ancião/USER) também não.
    if (isPastor) {
      return pastorChurchIds.includes(targetChurchId);
    }
    return !!user.churchId && user.churchId === targetChurchId;
  };

  return {
    userId: user.id,
    globalRole: user.globalRole,
    isUnrestrictedAdmin,
    canManageAllInChurch,
    churchId: user.churchId,
    pastorChurchIds,
    managedDepartmentIds,
    allDepartmentIds,
    isManagerOf,
    isInChurchScope,
  };
}

export interface DepartmentScopeWhere {
  id?: string | { in: string[] };
  churchId?: string | { in: string[] };
}

export interface AssignmentScopeWhere {
  id?: string;
  userId?: string;
  slot?: {
    departmentId?: { in: string[] };
    program?: {
      churchId?: string | { in: string[] };
    };
  };
}

export interface MemberScopeWhere {
  id?: string;
  churchId?: string | { in: string[] };
  memberships?: {
    some: {
      departmentId: { in: string[] };
    };
  };
}

/**
 * Cria cláusula de busca scoped no Prisma para Departamentos,
 * garantindo que consultas sejam filtradas pelo escopo do usuário (Anti-IDOR).
 */
export function buildDepartmentScopeWhere(
  user: UserContext | null | undefined,
  action: Action,
  targetChurchId?: string | null
): DepartmentScopeWhere {
  const scope = extractUserScope(user);

  if (!user || user.status !== 'ACTIVE') {
    return { id: '__DENIED_EMPTY__' };
  }

  // 1. ADMIN_MASTER: acesso global (filtrado apenas por congregação se especificado)
  if (scope.isUnrestrictedAdmin) {
    return targetChurchId ? { churchId: targetChurchId } : {};
  }

  // 2. PASTOR: congregações sob seus cuidados
  // Falha fechado: sem vínculos, nada; igreja pedida fora do vínculo, nada.
  if (user.globalRole === 'PASTOR') {
    if (targetChurchId) {
      return scope.pastorChurchIds.includes(targetChurchId)
        ? { churchId: targetChurchId }
        : { id: '__DENIED_EMPTY__' };
    }
    return scope.pastorChurchIds.length > 0
      ? { churchId: { in: scope.pastorChurchIds } }
      : { id: '__DENIED_EMPTY__' };
  }

  // 3. ELDER: sua congregação local (a igreja vem do usuário, nunca do cliente)
  if (user.globalRole === 'ELDER') {
    if (!user.churchId || (targetChurchId && targetChurchId !== user.churchId)) {
      return { id: '__DENIED_EMPTY__' };
    }
    return { churchId: user.churchId };
  }

  // 4. GESTOR / MEMBRO
  // Para visualização de departamentos (ex: lista pública interna da igreja)
  if (action === 'department:view') {
    if (!user.churchId || (targetChurchId && targetChurchId !== user.churchId)) {
      return { id: '__DENIED_EMPTY__' };
    }
    return { churchId: user.churchId };
  }

  // Para ações de alteração/gestão (ex: department:update, member:add, etc.)
  // Filtrado exclusivamente nos departamentos onde é gestor
  if (scope.managedDepartmentIds.length > 0) {
    return {
      id: { in: scope.managedDepartmentIds },
      ...(user.churchId ? { churchId: user.churchId } : {}),
    };
  }

  // Voluntário comum não tem escopo de gestão
  return { id: '__DENIED_EMPTY__' };
}

/**
 * Cria cláusula de busca scoped no Prisma para Escalas (Assignments),
 * garantindo que IDs de escalas fornecidos pelo cliente sejam validados diretamente no WHERE.
 */
export function buildAssignmentScopeWhere(
  user: UserContext | null | undefined,
  action: Action,
  targetChurchId?: string | null
): AssignmentScopeWhere {
  const scope = extractUserScope(user);

  if (!user || user.status !== 'ACTIVE') {
    return { id: '__DENIED_EMPTY__' };
  }

  // Ações de confirmação/desmarcação e visualização própria
  if (
    action === 'assignment:confirm:own' ||
    action === 'assignment:decline:own' ||
    action === 'assignment:view:own'
  ) {
    return { userId: user.id };
  }

  // ADMIN_MASTER: irrestrito
  if (scope.isUnrestrictedAdmin) {
    return targetChurchId ? { slot: { program: { churchId: targetChurchId } } } : {};
  }

  // PASTOR: igrejas sob cuidado pastoral
  if (user.globalRole === 'PASTOR') {
    if (targetChurchId) {
      return scope.pastorChurchIds.includes(targetChurchId)
        ? { slot: { program: { churchId: targetChurchId } } }
        : { id: '__DENIED_EMPTY__' };
    }
    if (scope.pastorChurchIds.length > 0) {
      return { slot: { program: { churchId: { in: scope.pastorChurchIds } } } };
    }
    return { id: '__DENIED_EMPTY__' };
  }

  // ELDER: toda a sua igreja (a igreja vem do usuário, nunca do cliente)
  if (user.globalRole === 'ELDER') {
    if (!user.churchId || (targetChurchId && targetChurchId !== user.churchId)) {
      return { id: '__DENIED_EMPTY__' };
    }
    return { slot: { program: { churchId: user.churchId } } };
  }

  // GESTOR: apenas escalas dos departamentos sob sua gestão
  if (scope.managedDepartmentIds.length > 0) {
    return {
      slot: {
        departmentId: { in: scope.managedDepartmentIds },
      },
    };
  }

  // Membro comum tentando alterar escala de outros
  return { id: '__DENIED_EMPTY__' };
}

/**
 * Cria cláusula de busca scoped no Prisma para Voluntários/Membros,
 * garantindo que a consulta retorne apenas membros dentro da congregação ou departamentos permitidos.
 */
export function buildMemberScopeWhere(
  user: UserContext | null | undefined,
  action: Action,
  targetChurchId?: string | null
): MemberScopeWhere {
  const scope = extractUserScope(user);

  if (!user || user.status !== 'ACTIVE') {
    return { id: '__DENIED_EMPTY__' };
  }

  // Ações de perfil próprio
  if (
    action === 'profile:view:own' ||
    action === 'profile:update:own' ||
    action === 'profile:export:own'
  ) {
    return { id: user.id };
  }

  // ADMIN_MASTER: irrestrito
  if (scope.isUnrestrictedAdmin) {
    return targetChurchId ? { churchId: targetChurchId } : {};
  }

  // PASTOR: suas congregações
  if (user.globalRole === 'PASTOR') {
    if (targetChurchId) {
      return scope.pastorChurchIds.includes(targetChurchId)
        ? { churchId: targetChurchId }
        : { id: '__DENIED_EMPTY__' };
    }
    if (scope.pastorChurchIds.length > 0) {
      return { churchId: { in: scope.pastorChurchIds } };
    }
    return { id: '__DENIED_EMPTY__' };
  }

  // ELDER: sua congregação local (a igreja vem do usuário, nunca do cliente)
  if (user.globalRole === 'ELDER') {
    if (!user.churchId || (targetChurchId && targetChurchId !== user.churchId)) {
      return { id: '__DENIED_EMPTY__' };
    }
    return { churchId: user.churchId };
  }

  // GESTOR: voluntários vinculados aos departamentos que ele gerencia
  if (scope.managedDepartmentIds.length > 0) {
    return {
      memberships: {
        some: {
          departmentId: { in: scope.managedDepartmentIds },
        },
      },
      ...(user.churchId ? { churchId: user.churchId } : {}),
    };
  }

  // Membro comum não tem escopo para gerenciar outros voluntários
  return { id: '__DENIED_EMPTY__' };
}

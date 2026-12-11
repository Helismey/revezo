import { prisma } from '@revezo/db';
import { can, type Action, type GlobalRole, type UserContext } from '@revezo/domain';

/**
 * Validação de escopo de programas no servidor (S4).
 *
 * `can(..., { departmentIds })` usa "gestor de ALGUM dos departamentos"; para criar, clonar ou excluir
 * um programa multidepartamental isso é insuficiente. Aqui exigimos autoridade sobre TODOS os
 * departamentos envolvidos (da lista do programa e dos slots), todos existentes e da igreja certa.
 */

export type ProgramScopeResult = { ok: true } | { ok: false; status: 400 | 403; error: string };

type ProgramScopeAction = Extract<Action, 'program:create' | 'program:clone' | 'program:delete'>;

interface SlotRef {
  departmentId: string;
  functionId?: string | null;
}

const FORA_DO_ESCOPO = 'Você não tem permissão para gerenciar programas em um ou mais dos departamentos informados';

/**
 * Exige `can(user, action)` em CADA departamento (consultado no banco, com a igreja real dele).
 * Departamento inexistente ou de outra igreja que a ativa => negado.
 */
export async function assertAuthorityOverDepartments(params: {
  user: UserContext;
  action: ProgramScopeAction;
  activeChurchId?: string | null;
  departmentIds: string[];
  createdByRole?: GlobalRole | null;
}): Promise<ProgramScopeResult> {
  const { user, action, activeChurchId, createdByRole } = params;
  const ids = Array.from(new Set(params.departmentIds));

  if (ids.length === 0) {
    // Sem departamento associado: só quem tem autoridade global (Admin/Pastor/Ancião) passa.
    return can(user, action, { churchId: activeChurchId || undefined, createdByRole })
      ? { ok: true }
      : { ok: false, status: 403, error: FORA_DO_ESCOPO };
  }

  const departments = await prisma.department.findMany({
    where: { id: { in: ids } },
    select: { id: true, churchId: true },
  });

  if (departments.length !== ids.length) {
    return { ok: false, status: 403, error: FORA_DO_ESCOPO };
  }

  for (const dept of departments) {
    if (activeChurchId && dept.churchId !== activeChurchId) {
      return { ok: false, status: 403, error: FORA_DO_ESCOPO };
    }
    const allowed = can(user, action, {
      churchId: dept.churchId || undefined,
      departmentId: dept.id,
      createdByRole,
    });
    if (!allowed) {
      return { ok: false, status: 403, error: FORA_DO_ESCOPO };
    }
  }

  return { ok: true };
}

/**
 * Criação (individual ou recorrente): autoridade sobre todos os departamentos, cada slot em um
 * departamento do programa e cada função pertencendo ao departamento do seu slot.
 */
export async function validateProgramCreationScope(params: {
  user: UserContext;
  action: 'program:create';
  activeChurchId?: string | null;
  departmentIds: string[];
  slots: SlotRef[];
}): Promise<ProgramScopeResult> {
  const { departmentIds, slots } = params;
  const permitidos = new Set(departmentIds);

  if (slots.some((s) => !permitidos.has(s.departmentId))) {
    return {
      ok: false,
      status: 400,
      error: 'Cada parte do programa deve pertencer a um dos departamentos selecionados',
    };
  }

  const authority = await assertAuthorityOverDepartments({
    user: params.user,
    action: params.action,
    activeChurchId: params.activeChurchId,
    departmentIds,
  });
  if (!authority.ok) return authority;

  const functionIds = Array.from(
    new Set(slots.map((s) => s.functionId).filter((id): id is string => !!id))
  );
  if (functionIds.length > 0) {
    const functions = await prisma.departmentFunction.findMany({
      where: { id: { in: functionIds } },
      select: { id: true, departmentId: true },
    });
    const deptOfFunction = new Map(functions.map((f) => [f.id, f.departmentId]));
    for (const slot of slots) {
      if (slot.functionId && deptOfFunction.get(slot.functionId) !== slot.departmentId) {
        return {
          ok: false,
          status: 400,
          error: 'A função informada não pertence ao departamento da parte do programa',
        };
      }
    }
  }

  return { ok: true };
}

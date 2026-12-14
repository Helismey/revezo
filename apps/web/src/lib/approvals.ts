import { prisma, type Prisma } from '@revezo/db';
import { can, type UserContext } from '@revezo/domain';

/**
 * Central de Aprovações: escopo único de cada fila (cadastros, escalas preliminares, trocas).
 * Usado pela página `/aprovacoes`, por `/api/trocas`, pelo badge do menu e pelo card da home,
 * para que a contagem e a lista nunca divirjam. Todas as regras falham fechado.
 */

export type ApprovalTab = 'cadastros' | 'escalas' | 'trocas';

/** Ordem de exibição e de escolha da aba inicial. */
export const APPROVAL_TABS: readonly ApprovalTab[] = ['cadastros', 'escalas', 'trocas'];

export interface ApprovalPermissions {
  cadastros: boolean;
  escalas: boolean;
  trocas: boolean;
}

export interface ApprovalCounts {
  cadastros: number;
  escalas: number;
  trocas: number;
  total: number;
}

type ApproverContext = UserContext;

export function managedDepartmentIds(ctx: ApproverContext): string[] {
  return ctx.departmentMemberships.filter((m) => m.role === 'MANAGER').map((m) => m.departmentId);
}

function isChurchLeader(ctx: ApproverContext): boolean {
  return ctx.globalRole === 'ADMIN_MASTER' || ctx.globalRole === 'PASTOR' || ctx.globalRole === 'ELDER';
}

/**
 * Sem igreja ativa, só o ADMIN_MASTER tem escopo global. Pastor sem `PastorChurch` (e qualquer outro
 * perfil) fica sem escopo: cadastros e escalas pendentes são negados (fail closed), nunca "sem filtro".
 */
export function lacksChurchScope(ctx: ApproverContext, activeChurchId?: string | null): boolean {
  return ctx.globalRole !== 'ADMIN_MASTER' && !activeChurchId;
}

/**
 * Escopo dos pedidos de troca aguardando aprovação (PENDING_MANAGER), ou `null` quando o usuário
 * não aprova nenhuma troca nesse contexto (fail closed: nada é listado nem contado).
 *
 * - Com igreja ativa: admin vê a igreja; pastor só se a igreja é uma das suas; ancião só a sua;
 *   gestor só os departamentos que gerencia (dentro da igreja ativa). Qualquer outro caso: `null`.
 *   (Antes, quem não casava com nenhuma regra ficava com filtro `{}` e via todos os pedidos.)
 * - Sem igreja ativa: admin vê todas; pastor as suas; ancião a sua (sem igreja: `null`); gestor os seus departamentos.
 */
export function buildPendingSwapWhere(
  ctx: ApproverContext | null | undefined,
  activeChurchId?: string | null,
): Prisma.SwapRequestWhereInput | null {
  if (!ctx) return null;
  const isAdmin = ctx.globalRole === 'ADMIN_MASTER';
  const isPastor = ctx.globalRole === 'PASTOR';
  const isElder = ctx.globalRole === 'ELDER';
  const managed = managedDepartmentIds(ctx);
  const base = { status: 'PENDING_MANAGER' as const };

  if (activeChurchId) {
    if (
      isAdmin ||
      (isPastor && Boolean(ctx.pastorChurchIds?.includes(activeChurchId))) ||
      (isElder && ctx.churchId === activeChurchId)
    ) {
      return { ...base, assignment: { slot: { department: { churchId: activeChurchId } } } };
    }
    if (managed.length > 0) {
      return {
        ...base,
        assignment: { slot: { departmentId: { in: managed }, department: { churchId: activeChurchId } } },
      };
    }
    return null;
  }

  if (isAdmin) return base;
  if (isPastor) {
    const churches = ctx.pastorChurchIds ?? [];
    if (churches.length > 0) {
      return { ...base, assignment: { slot: { department: { churchId: { in: churches } } } } };
    }
  }
  if (isElder && ctx.churchId) {
    return { ...base, assignment: { slot: { department: { churchId: ctx.churchId } } } };
  }
  if (managed.length > 0) {
    return { ...base, assignment: { slot: { departmentId: { in: managed } } } };
  }
  return null;
}

/** Cadastros pendentes visíveis ao aprovador (igreja ativa; admin vê todas as igrejas). */
export function buildPendingRegistrationWhere(
  ctx: ApproverContext,
  activeChurchId?: string | null,
): Prisma.UserWhereInput {
  if (ctx.globalRole === 'ADMIN_MASTER') return { status: 'PENDING' };
  // Sem igreja ativa: nenhum cadastro (lista vazia), nunca todas as igrejas.
  if (!activeChurchId) return { status: 'PENDING', id: { in: [] } };
  return { status: 'PENDING', churchId: activeChurchId };
}

/**
 * Escalas preliminares pendentes. Uma única chave `slot` combina departamento e igreja
 * (chaves repetidas num objeto se sobrescrevem e anulavam o filtro do gestor).
 */
export function buildPendingScheduleWhere(
  ctx: ApproverContext,
  activeChurchId?: string | null,
): Prisma.AssignmentWhereInput {
  // Sem igreja ativa (e sem ser admin): nenhuma escala (lista vazia), nunca todas as igrejas.
  if (lacksChurchScope(ctx, activeChurchId)) return { status: 'PENDING_APPROVAL', id: { in: [] } };
  return {
    status: 'PENDING_APPROVAL',
    slot: {
      ...(!isChurchLeader(ctx) ? { departmentId: { in: managedDepartmentIds(ctx) } } : {}),
      ...(activeChurchId ? { department: { churchId: activeChurchId } } : {}),
    },
  };
}

/** Quais abas o usuário pode ver. Decidido no servidor; abas sem permissão nem são renderizadas. */
export function getApprovalPermissions(
  ctx: ApproverContext | null | undefined,
  activeChurchId?: string | null,
): ApprovalPermissions {
  if (!ctx) return { cadastros: false, escalas: false, trocas: false };
  const managed = managedDepartmentIds(ctx);
  const hasScope = !lacksChurchScope(ctx, activeChurchId);
  return {
    cadastros:
      hasScope &&
      can(ctx, 'registration:approve', {
        churchId: activeChurchId ?? undefined,
        departmentIds: managed,
      }),
    escalas:
      hasScope &&
      can(ctx, 'schedule:approve', {
        churchId: activeChurchId ?? undefined,
        departmentIds: managed,
      }),
    trocas: buildPendingSwapWhere(ctx, activeChurchId) !== null,
  };
}

export function hasAnyApproval(perms: ApprovalPermissions): boolean {
  return perms.cadastros || perms.escalas || perms.trocas;
}

/**
 * Aba inicial: `?aba=` explícito (e permitido) vence; senão a primeira com pendência
 * (cadastros, escalas, trocas); sem pendência, a primeira disponível. `null` se não há aba.
 */
export function pickApprovalTab(
  requested: string | null | undefined,
  perms: ApprovalPermissions,
  counts: Pick<ApprovalCounts, ApprovalTab>,
): ApprovalTab | null {
  const allowed = APPROVAL_TABS.filter((t) => perms[t]);
  if (allowed.length === 0) return null;
  if (requested && (allowed as readonly string[]).includes(requested)) return requested as ApprovalTab;
  return allowed.find((t) => counts[t] > 0) ?? allowed[0];
}

const swapInclude = {
  requester: { select: { id: true, name: true, photoUrl: true } },
  targetUser: { select: { id: true, name: true, photoUrl: true } },
  assignment: {
    include: { slot: { include: { program: true, department: true, function: true } } },
  },
  reviewedBy: { select: { id: true, name: true } },
} satisfies Prisma.SwapRequestInclude;

/** Trocas aguardando a decisão deste aprovador, já no escopo dele. Vazio quando não aprova nenhuma. */
export async function getPendingSwapsForApprover(
  ctx: ApproverContext | null | undefined,
  activeChurchId?: string | null,
) {
  const where = buildPendingSwapWhere(ctx, activeChurchId);
  if (!where) return [];
  return prisma.swapRequest.findMany({
    where,
    include: swapInclude,
    orderBy: { updatedAt: 'desc' },
  });
}

export async function countPendingSwapsForApprover(
  ctx: ApproverContext | null | undefined,
  activeChurchId?: string | null,
): Promise<number> {
  const where = buildPendingSwapWhere(ctx, activeChurchId);
  return where ? prisma.swapRequest.count({ where }) : 0;
}

/** Contadores de cada fila dentro do escopo do usuário (0 nas abas sem permissão). */
export async function getApprovalCounts(
  ctx: ApproverContext | null | undefined,
  activeChurchId?: string | null,
  perms: ApprovalPermissions = getApprovalPermissions(ctx, activeChurchId),
): Promise<ApprovalCounts> {
  if (!ctx) return { cadastros: 0, escalas: 0, trocas: 0, total: 0 };
  const [cadastros, escalas, trocas] = await Promise.all([
    perms.cadastros ? prisma.user.count({ where: buildPendingRegistrationWhere(ctx, activeChurchId) }) : 0,
    perms.escalas ? prisma.assignment.count({ where: buildPendingScheduleWhere(ctx, activeChurchId) }) : 0,
    perms.trocas ? countPendingSwapsForApprover(ctx, activeChurchId) : 0,
  ]);
  return { cadastros, escalas, trocas, total: cadastros + escalas + trocas };
}

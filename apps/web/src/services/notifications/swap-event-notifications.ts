import { prisma } from '@revezo/db';
import {
  CandidateUser,
  SlotRequirement,
  validateSwapProposal,
  renderSwapOpenRequestNoticeMessage,
  renderSwapResponseNoticeMessage,
  renderSwapPendingManagerNoticeMessage,
  renderSwapRejectedNoticeMessage,
  renderSwapCancelledNoticeMessage,
} from '@revezo/domain';
import { getBaseUrl, sendEventNotice } from './event-notifications';

/**
 * Item 3: avisos do ciclo de trocas. Chamar pós-transação (via `runAfterResponse`); nunca lançam.
 * Cada aviso tem dedupeKey por (evento, troca, destinatário) para disparar no máximo uma vez.
 * Nenhuma mensagem inclui motivo/notas do gestor nem contatos de terceiros.
 */

/** Teto de colegas avisados por pedido aberto (proteção ao limite diário e a spam). */
export const MAX_OPEN_SWAP_RECIPIENTS = 25;

const swapInclude = {
  requester: true,
  targetUser: true,
  assignment: { include: { slot: { include: { program: true, department: true, function: true } } } },
} as const;

type LoadedSwap = NonNullable<Awaited<ReturnType<typeof loadSwap>>>;

async function loadSwap(swapRequestId: string) {
  return prisma.swapRequest.findUnique({ where: { id: swapRequestId }, include: swapInclude });
}

function slotInfo(swap: LoadedSwap) {
  const s = swap.assignment.slot;
  return {
    programTitle: s.program.title,
    departmentName: s.department.name,
    functionName: s.function?.name,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
  };
}

/** Pedido ABERTO (sem alvo): avisa colegas elegíveis do departamento, no máximo MAX_OPEN_SWAP_RECIPIENTS. */
export async function notifySwapOpenRequest(params: { swapRequestId: string }): Promise<void> {
  try {
    const swap = await loadSwap(params.swapRequestId);
    if (!swap || swap.status !== 'PENDING_TARGET' || swap.targetUserId) return;

    const slot = swap.assignment.slot;
    const members = await prisma.departmentMember.findMany({
      where: {
        departmentId: slot.departmentId,
        userId: { not: swap.requesterId },
        user: { status: 'ACTIVE' },
      },
      include: {
        user: {
          include: {
            memberships: { include: { functions: true } },
            availabilities: true,
            assignments: {
              where: { status: { in: ['PENDING', 'CONFIRMED', 'PENDING_APPROVAL'] } },
              include: { slot: { include: { program: true, department: true } } },
            },
          },
        },
      },
    });

    const slotReq: SlotRequirement = {
      id: slot.id,
      departmentId: slot.departmentId,
      functionId: slot.functionId,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
    };
    const churchId = slot.department.churchId;

    const eligible = members.filter((m) => {
      const u = m.user;
      if (churchId && u.churchId && u.churchId !== churchId) return false;
      const candidate: CandidateUser = {
        id: u.id,
        name: u.name,
        status: u.status,
        departmentMemberships: u.memberships.map((mm) => ({
          departmentId: mm.departmentId,
          functions: mm.functions.map((f) => ({ functionId: f.functionId })),
        })),
        availabilities: u.availabilities.map((av) => ({
          kind: av.kind,
          weekday: av.weekday,
          from: av.from,
          to: av.to,
        })),
        assignments: u.assignments.map((a) => ({
          id: a.id,
          slotId: a.slotId,
          departmentId: a.slot.departmentId,
          startsAt: a.slot.startsAt,
          endsAt: a.slot.endsAt,
          // Pendente de aprovação ocupa o horário como uma escala PENDING (igual à camada transacional)
          status: a.status === 'PENDING_APPROVAL' ? 'PENDING' : a.status,
          departmentName: a.slot.department.name,
          programTitle: a.slot.program.title,
        })),
      };
      return validateSwapProposal({ requesterId: swap.requesterId, targetCandidate: candidate, originSlot: slotReq }).valid;
    });

    const swapsUrl = `${getBaseUrl()}/minha-escala?aba=trocas`;
    for (const m of eligible.slice(0, MAX_OPEN_SWAP_RECIPIENTS)) {
      await sendEventNotice({
        user: m.user,
        event: 'SWAP',
        dedupeKey: `swap-open:${swap.id}:${m.userId}`,
        assignmentId: swap.assignmentId,
        message: renderSwapOpenRequestNoticeMessage({
          ...slotInfo(swap),
          colleagueName: m.user.name,
          requesterName: swap.requester.name,
          swapsUrl,
        }),
      });
    }
  } catch (err) {
    console.error('Erro ao avisar colegas sobre pedido de troca aberto:', err instanceof Error ? err.message : err);
  }
}

/** O colega aceitou/recusou: avisa o solicitante; se aceitou, avisa também os gestores. */
export async function notifySwapResponded(params: {
  swapRequestId: string;
  action: 'ACCEPT' | 'REJECT';
}): Promise<void> {
  try {
    const swap = await loadSwap(params.swapRequestId);
    if (!swap || !swap.targetUser) return;
    const accepted = params.action === 'ACCEPT';
    if (accepted && swap.status !== 'PENDING_MANAGER') return;
    if (!accepted && swap.status !== 'REJECTED') return;

    const baseUrl = getBaseUrl();
    const info = slotInfo(swap);

    await sendEventNotice({
      user: swap.requester,
      event: 'SWAP',
      dedupeKey: `swap-response:${accepted ? 'accepted' : 'declined'}:${swap.id}:${swap.requesterId}`,
      assignmentId: swap.assignmentId,
      message: renderSwapResponseNoticeMessage({
        ...info,
        requesterName: swap.requester.name,
        targetName: swap.targetUser.name,
        accepted,
        swapsUrl: `${baseUrl}/minha-escala?aba=trocas&sub=solicitadas`,
      }),
    });

    if (!accepted) return;

    const managers = await prisma.departmentMember.findMany({
      where: {
        departmentId: swap.assignment.slot.departmentId,
        role: 'MANAGER',
        user: { status: 'ACTIVE' },
        userId: { notIn: [swap.requesterId, swap.targetUser.id] },
      },
      include: { user: true },
    });
    for (const mgr of managers) {
      await sendEventNotice({
        user: mgr.user,
        event: 'SWAP',
        dedupeKey: `swap-pending-manager:${swap.id}:${mgr.userId}`,
        assignmentId: swap.assignmentId,
        message: renderSwapPendingManagerNoticeMessage({
          ...info,
          managerName: mgr.user.name,
          requesterName: swap.requester.name,
          targetName: swap.targetUser.name,
          approvalsUrl: `${baseUrl}/aprovacoes?aba=trocas`,
        }),
      });
    }
  } catch (err) {
    console.error('Erro ao notificar resposta de troca:', err instanceof Error ? err.message : err);
  }
}

/** Rejeição pela liderança: avisa solicitante e alvo (sem expor as notas do gestor). */
export async function notifySwapRejectedByManager(params: { swapRequestId: string }): Promise<void> {
  try {
    const swap = await loadSwap(params.swapRequestId);
    if (!swap || swap.status !== 'REJECTED') return;
    const scheduleUrl = `${getBaseUrl()}/minha-escala`;
    const info = slotInfo(swap);

    await sendEventNotice({
      user: swap.requester,
      event: 'SWAP',
      dedupeKey: `swap-rejected:${swap.id}:${swap.requesterId}`,
      assignmentId: swap.assignmentId,
      message: renderSwapRejectedNoticeMessage({
        ...info,
        recipientName: swap.requester.name,
        role: 'REQUESTER',
        scheduleUrl,
      }),
    });
    if (swap.targetUser && swap.targetUser.id !== swap.requesterId) {
      await sendEventNotice({
        user: swap.targetUser,
        event: 'SWAP',
        dedupeKey: `swap-rejected:${swap.id}:${swap.targetUser.id}`,
        assignmentId: swap.assignmentId,
        message: renderSwapRejectedNoticeMessage({
          ...info,
          recipientName: swap.targetUser.name,
          role: 'TARGET',
          scheduleUrl,
        }),
      });
    }
  } catch (err) {
    console.error('Erro ao notificar rejeição de troca:', err instanceof Error ? err.message : err);
  }
}

/** Cancelamento pelo solicitante: avisa o alvo, se já havia um. */
export async function notifySwapCancelled(params: { swapRequestId: string }): Promise<void> {
  try {
    const swap = await loadSwap(params.swapRequestId);
    if (!swap || swap.status !== 'CANCELLED' || !swap.targetUser) return;
    await sendEventNotice({
      user: swap.targetUser,
      event: 'SWAP',
      dedupeKey: `swap-cancelled:${swap.id}:${swap.targetUser.id}`,
      assignmentId: swap.assignmentId,
      message: renderSwapCancelledNoticeMessage({
        ...slotInfo(swap),
        targetName: swap.targetUser.name,
        requesterName: swap.requester.name,
        swapsUrl: `${getBaseUrl()}/minha-escala?aba=trocas`,
      }),
    });
  } catch (err) {
    console.error('Erro ao notificar cancelamento de troca:', err instanceof Error ? err.message : err);
  }
}

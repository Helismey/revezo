import { prisma } from '@revezo/db';
import { notifyAutoSubstitution, notifyManagerOpenSlot } from './swap-and-sub-notifications';

/** Prefixo do motivo gravado por `removeDepartmentMemberInternal` ao reprocessar as escalas. */
export const UNLINK_REASON_PREFIX = 'Desvinculado do departamento';

/**
 * Item 5: depois de desvincular um voluntário, avisa quem ficou sem escala silenciosa.
 * - vaga sem substituto: gestores do departamento (notifyManagerOpenSlot, cause UNLINKED);
 * - vaga com substituto automático: o substituto (e gestores) via notifyAutoSubstitution.
 * Pós-transação, sem lançar. Idempotente (dedupeKeys por escala/gestor dentro dos notificadores).
 */
export async function notifyDepartmentUnlinkOutcome(params: {
  userId: string;
  departmentId: string;
  actorId: string;
}): Promise<{ openSlots: number; substitutes: number }> {
  const outcome = { openSlots: 0, substitutes: 0 };
  try {
    const reprocessed = await prisma.assignment.findMany({
      where: {
        userId: params.userId,
        status: { in: ['DECLINED', 'SUBSTITUTED'] },
        declinedReason: { startsWith: UNLINK_REASON_PREFIX },
        slot: { departmentId: params.departmentId, startsAt: { gte: new Date() } },
      },
      select: { id: true, status: true },
    });

    for (const original of reprocessed) {
      const substitute = await prisma.assignment.findFirst({
        where: { replacedById: original.id, status: { in: ['PENDING', 'CONFIRMED'] } },
        select: { id: true },
      });
      if (substitute) {
        await notifyAutoSubstitution({
          substituteAssignmentId: substitute.id,
          originalAssignmentId: original.id,
          reason: `${UNLINK_REASON_PREFIX}.`,
          actorId: params.actorId,
        });
        outcome.substitutes++;
      } else {
        await notifyManagerOpenSlot({ assignmentId: original.id, cause: 'UNLINKED' });
        outcome.openSlots++;
      }
    }
  } catch (err) {
    console.error('Erro ao notificar desfecho da desvinculação:', err instanceof Error ? err.message : err);
  }
  return outcome;
}

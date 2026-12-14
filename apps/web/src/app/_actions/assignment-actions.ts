'use server';

import { revalidatePath } from 'next/cache';
import { confirmAssignmentWithAudit, declineWithAutoSubstitution } from '@revezo/db';
import { getSession } from '@/lib/auth-service';
import { runAfterResponse } from '@/services/notifications/event-notifications';
import {
  notifyAutoSubstitution,
  notifyManagerOpenSlot,
} from '@/services/notifications/swap-and-sub-notifications';

/**
 * Server actions únicas para o voluntário confirmar ou desmarcar a PRÓPRIA escala.
 *
 * - O ator vem sempre da sessão (nunca do formulário); o dono da escala é validado no banco (anti-IDOR).
 * - Erros esperados (escala alheia, inexistente, já desmarcada) são tratados aqui: não viram
 *   exceção não tratada na tela. A tela é revalidada de qualquer forma para refletir o estado real.
 */

const PATHS_TO_REVALIDATE = ['/', '/minha-escala', '/escalas'] as const;

export type AssignmentActionResult = { ok: true } | { ok: false; error: string };

function revalidateAssignmentViews() {
  for (const path of PATHS_TO_REVALIDATE) {
    revalidatePath(path);
  }
}

const MAX_REASON_LENGTH = 200;

/** Lê texto do formulário; recorta ao limite (padrão 200) para o motivo não virar vetor de abuso. */
function readString(formData: FormData, key: string, maxLength = MAX_REASON_LENGTH): string | undefined {
  const value = formData.get(key);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

const GENERIC_ERROR = 'Não foi possível concluir a ação. Tente novamente.';

/**
 * Traduz o erro para uma mensagem pt-BR segura. Nunca devolve `err.message` cru (pode conter
 * detalhe técnico de banco/Prisma); só mensagens de domínio conhecidas viram texto específico.
 */
function friendlyActionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  if (/negada/i.test(raw)) return 'Você não tem permissão para alterar esta escala.';
  if (/já foi desmarcada/i.test(raw)) return 'Esta escala já foi desmarcada.';
  if (/não encontrada/i.test(raw)) return 'Escala não encontrada.';
  return GENERIC_ERROR;
}

/** Só para log interno (nunca vai para a resposta). */
function logMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function runConfirm(formData: FormData): Promise<AssignmentActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Sessão expirada. Entre novamente.' };

  const assignmentId = readString(formData, 'assignmentId');
  if (!assignmentId) return { ok: false, error: 'Escala não informada.' };

  try {
    await confirmAssignmentWithAudit({ assignmentId, actorId: session.userId });
    return { ok: true };
  } catch (err) {
    console.error('Falha ao confirmar escala:', logMessage(err));
    return { ok: false, error: friendlyActionError(err) };
  }
}

async function runDecline(formData: FormData): Promise<AssignmentActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Sessão expirada. Entre novamente.' };

  const assignmentId = readString(formData, 'assignmentId');
  if (!assignmentId) return { ok: false, error: 'Escala não informada.' };
  const reason = readString(formData, 'reason');

  try {
    const result = await declineWithAutoSubstitution({
      assignmentId,
      reason,
      actorId: session.userId,
    });

    // Notificações rodam depois da resposta (runAfterResponse): não atrasam nem derrubam a ação.
    if (result.autoSubstituted && result.newAssignment) {
      const substituteAssignmentId = result.newAssignment.id;
      runAfterResponse('substituição automática', () =>
        notifyAutoSubstitution({
          substituteAssignmentId,
          originalAssignmentId: assignmentId,
          reason,
          actorId: session.userId,
        })
      );
    } else {
      runAfterResponse('vaga aberta', () =>
        notifyManagerOpenSlot({
          assignmentId,
          reason,
          diagnosis: result.diagnosis,
        })
      );
    }
    return { ok: true };
  } catch (err) {
    console.error('Falha ao desmarcar escala:', logMessage(err));
    return { ok: false, error: friendlyActionError(err) };
  }
}

export async function confirmAssignmentAction(formData: FormData): Promise<void> {
  await runConfirm(formData);
  revalidateAssignmentViews();
}

export async function declineAssignmentAction(formData: FormData): Promise<void> {
  await runDecline(formData);
  revalidateAssignmentViews();
}

/**
 * Variantes que devolvem o resultado (em vez de `void`), para telas que mostram o erro no próprio
 * cartão com "Tentar de novo". Mesma validação, mesmo ator (sessão) e mesma revalidação das acima.
 */
export async function confirmAssignmentWithResult(formData: FormData): Promise<AssignmentActionResult> {
  const result = await runConfirm(formData);
  revalidateAssignmentViews();
  return result;
}

export async function declineAssignmentWithResult(formData: FormData): Promise<AssignmentActionResult> {
  const result = await runDecline(formData);
  revalidateAssignmentViews();
  return result;
}

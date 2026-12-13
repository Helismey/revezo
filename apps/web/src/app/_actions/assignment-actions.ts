'use server';

import { revalidatePath } from 'next/cache';
import { confirmAssignmentWithAudit, declineWithAutoSubstitution } from '@revezo/db';
import { getSession } from '@/lib/auth-service';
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

const PATHS_TO_REVALIDATE = ['/', '/minha-escala', '/escalas', '/slots-abertos'] as const;

export type AssignmentActionResult = { ok: true } | { ok: false; error: string };

function revalidateAssignmentViews() {
  for (const path of PATHS_TO_REVALIDATE) {
    revalidatePath(path);
  }
}

function readString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Não foi possível concluir a ação.';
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
    console.error('Falha ao confirmar escala:', errorMessage(err));
    return { ok: false, error: errorMessage(err) };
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

    // Notificações não podem derrubar nem atrasar a resposta: falhas só são registradas.
    if (result.autoSubstituted && result.newAssignment) {
      notifyAutoSubstitution({
        substituteAssignmentId: result.newAssignment.id,
        originalAssignmentId: assignmentId,
        reason,
        actorId: session.userId,
      }).catch((err) => console.error('Erro ao notificar substituto:', err));
    } else {
      notifyManagerOpenSlot({
        assignmentId,
        reason,
        diagnosis: result.diagnosis,
      }).catch((err) => console.error('Erro ao notificar gestor sobre vaga aberta:', err));
    }
    return { ok: true };
  } catch (err) {
    console.error('Falha ao desmarcar escala:', errorMessage(err));
    return { ok: false, error: errorMessage(err) };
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

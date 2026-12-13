import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { prisma, createConfirmationTokenWithAudit, requestPasswordResetToken } from '@revezo/db';
import {
  RenderedMessage,
  renderAssignmentNoticeMessage,
  renderLeaderActionNoticeMessage,
  renderPasswordResetMessage,
  renderMemberInviteMessage,
} from '@revezo/domain';
import { notificationDispatcher, DispatchResult } from './dispatcher';
import type { NotificationRecipient } from './types';

/**
 * Notificações de eventos (atribuição, aprovação, avisos à liderança, conta). Tudo passa pelo
 * dispatcher: opt-out, limite diário e idempotência (dedupeKey única) valem para todos.
 * Regras comuns: chamar DEPOIS da transação, sem `await` na rota (ver `runAfterResponse`) e nunca
 * lançar exceção (falha de canal não derruba a ação principal).
 *
 * LIMITAÇÃO CONHECIDA (pendente): `NotificationLog.kind` é o enum `ReminderKind`
 * (D7 | D2 | D1 | SUBSTITUTION | OPEN_SLOT) e não pode crescer sem migration. O tipo lógico real do
 * evento fica no prefixo da `dedupeKey` (ex.: `assignment-notice:`, `swap-requested:`); `kind` recebe
 * apenas o valor menos enganoso (ver `EVENT_LOG_KIND`). Nunca usamos D7/D2/D1 (lembretes).
 */
export type EventNoticeType =
  | 'ASSIGNMENT_NOTICE'
  | 'SCHEDULE_APPROVED'
  | 'LEADER_NOTICE'
  | 'SWAP'
  | 'OPEN_SLOT_ALERT'
  | 'ACCOUNT';

export const EVENT_LOG_KIND: Record<EventNoticeType, 'SUBSTITUTION' | 'OPEN_SLOT'> = {
  // Avisos ao voluntário sobre mudança na própria escala
  ASSIGNMENT_NOTICE: 'SUBSTITUTION',
  SCHEDULE_APPROVED: 'SUBSTITUTION',
  SWAP: 'SUBSTITUTION',
  // Avisos à liderança / conta (sem valor próprio no enum)
  LEADER_NOTICE: 'OPEN_SLOT',
  OPEN_SLOT_ALERT: 'OPEN_SLOT',
  ACCOUNT: 'OPEN_SLOT',
};

export function getBaseUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  if (process.env.NEXTAUTH_URL) return process.env.NEXTAUTH_URL.replace(/\/$/, '');
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  return 'http://localhost:3000';
}

export interface NotifiableUser {
  id: string;
  name: string;
  email: string;
  phonePrimary?: string | null;
  preferredChannel: string;
  optOutWhatsapp: boolean;
  optOutEmail: boolean;
  optOutPush: boolean;
  optOutSms: boolean;
}

export function toRecipient(user: NotifiableUser): NotificationRecipient {
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    phonePrimary: user.phonePrimary,
    preferredChannel: user.preferredChannel as NotificationRecipient['preferredChannel'],
    optOutWhatsapp: user.optOutWhatsapp,
    optOutEmail: user.optOutEmail,
    optOutPush: user.optOutPush,
    optOutSms: user.optOutSms,
  };
}

/**
 * Executa o envio depois de a resposta HTTP sair (Next `after`), sem derrubar a ação principal.
 * Fora de um escopo de requisição (testes, scripts) cai para uma promessa solta com catch.
 */
export function runAfterResponse(label: string, task: () => Promise<unknown>): void {
  const safe = async () => {
    try {
      await task();
    } catch (err) {
      console.error(`[notificacoes] falha em ${label}:`, err instanceof Error ? err.message : err);
    }
  };
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/** Envio único de um evento; nunca lança. `message` pode ser função (montada após a reserva). */
export async function sendEventNotice(params: {
  user: NotifiableUser;
  event: EventNoticeType;
  dedupeKey?: string;
  message: RenderedMessage | (() => Promise<RenderedMessage>);
  assignmentId?: string;
  forcedChannel?: 'whatsapp' | 'email' | 'push' | 'sms';
}): Promise<DispatchResult | null> {
  try {
    return await notificationDispatcher.dispatch({
      forcedChannel: params.forcedChannel,
      recipient: toRecipient(params.user),
      message: params.message,
      assignmentId: params.assignmentId,
      kind: EVENT_LOG_KIND[params.event],
      dedupeKey: params.dedupeKey,
    });
  } catch (err) {
    console.error(
      `[notificacoes] falha ao despachar ${params.event}:`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

const hourBucket = () => Math.floor(Date.now() / 3_600_000);

const assignmentInclude = {
  user: true,
  slot: { include: { program: true, department: true, function: true } },
} as const;

/**
 * Item 1 e 2: avisa o voluntário escalado (atribuição manual) ou cuja escala preliminar foi
 * aprovada. Não notifica quando o status é PENDING_APPROVAL (a liderança ainda não aprovou).
 * A chave de idempotência tem janela de 1 h para permitir nova atribuição legítima depois.
 */
export async function notifyAssignmentScheduled(params: {
  assignmentId: string;
  actorId: string;
  reason: 'ASSIGNED' | 'APPROVED';
}): Promise<DispatchResult | null> {
  const { assignmentId, actorId, reason } = params;
  try {
    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: assignmentInclude,
    });
    if (!assignment || assignment.user.status !== 'ACTIVE') return null;
    if (assignment.status !== 'PENDING' && assignment.status !== 'CONFIRMED') return null;

    const baseUrl = getBaseUrl();
    const bucket =
      reason === 'APPROVED' && assignment.approvedAt
        ? String(assignment.approvedAt.getTime())
        : String(hourBucket());

    return await sendEventNotice({
      user: assignment.user,
      event: reason === 'APPROVED' ? 'SCHEDULE_APPROVED' : 'ASSIGNMENT_NOTICE',
      dedupeKey: `assignment-notice:${reason}:${assignment.id}:${bucket}`,
      assignmentId: assignment.id,
      // Token só é emitido depois da reserva de idempotência (emitir revoga o token anterior)
      message: async () => {
        const token = await createConfirmationTokenWithAudit({
          assignmentId: assignment.id,
          maxDays: 7,
          actorId,
          baseUrl,
        });
        return renderAssignmentNoticeMessage({
          volunteerName: assignment.user.name,
          programTitle: assignment.slot.program.title,
          departmentName: assignment.slot.department.name,
          functionName: assignment.slot.function?.name,
          startsAt: assignment.slot.startsAt,
          endsAt: assignment.slot.endsAt,
          confirmationUrl: `${baseUrl}/confirmar/${token.rawToken}`,
          reason,
        });
      },
    });
  } catch (err) {
    console.error('Erro ao notificar escala atribuída:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Item 2: lote de escalas liberadas pela aprovação da liderança. */
export async function notifyAssignmentsApproved(params: {
  assignmentIds: string[];
  actorId: string;
}): Promise<void> {
  for (const assignmentId of params.assignmentIds) {
    await notifyAssignmentScheduled({ assignmentId, actorId: params.actorId, reason: 'APPROVED' });
  }
}

async function activeManagers(departmentIds: string[]) {
  const memberships = await prisma.departmentMember.findMany({
    where: { departmentId: { in: departmentIds }, role: 'MANAGER', user: { status: 'ACTIVE' } },
    include: { user: true, department: { select: { id: true, name: true } } },
  });
  return memberships;
}

/** Item 4a: programas recorrentes criados. Um aviso por (lote, gestor) — idempotente. */
export async function notifyLeadersRecurringPrograms(params: {
  recurrenceGroupId: string;
  title: string;
  departmentIds: string[];
  createdCount: number;
}): Promise<void> {
  try {
    const managers = await activeManagers(params.departmentIds);
    const actionUrl = `${getBaseUrl()}/programas`;
    const sent = new Set<string>();
    for (const m of managers) {
      if (sent.has(m.userId)) continue; // gestor em vários departamentos recebe um único aviso
      sent.add(m.userId);
      await sendEventNotice({
        user: m.user,
        event: 'LEADER_NOTICE',
        dedupeKey: `leader-programs:${params.recurrenceGroupId}:${m.userId}`,
        message: renderLeaderActionNoticeMessage({
          leaderName: m.user.name,
          kind: 'RECURRING_PROGRAMS',
          departmentName: m.department.name,
          programTitle: params.title,
          count: params.createdCount,
          actionUrl,
        }),
      });
    }
  } catch (err) {
    console.error('Erro ao avisar líderes sobre programas recorrentes:', err instanceof Error ? err.message : err);
  }
}

/** Item 4b: escala preliminar aguardando aprovação dos gestores (gerada por Pastor/Ancião). */
export async function notifyLeadersPreliminarySchedule(params: {
  programId: string;
  assignmentIds: string[];
}): Promise<void> {
  try {
    if (params.assignmentIds.length === 0) return;
    const assignments = await prisma.assignment.findMany({
      where: { id: { in: params.assignmentIds }, status: 'PENDING_APPROVAL' },
      select: {
        id: true,
        slot: { select: { departmentId: true, program: { select: { title: true } } } },
      },
    });
    if (assignments.length === 0) return;

    const byDept = new Map<string, { ids: string[]; title: string }>();
    for (const a of assignments) {
      const entry = byDept.get(a.slot.departmentId) ?? { ids: [], title: a.slot.program.title };
      entry.ids.push(a.id);
      byDept.set(a.slot.departmentId, entry);
    }

    const managers = await activeManagers([...byDept.keys()]);
    const actionUrl = `${getBaseUrl()}/aprovacoes`;
    for (const m of managers) {
      const entry = byDept.get(m.departmentId);
      if (!entry) continue;
      const digest = createHash('sha256').update([...entry.ids].sort().join(',')).digest('hex').slice(0, 16);
      await sendEventNotice({
        user: m.user,
        event: 'LEADER_NOTICE',
        dedupeKey: `leader-prelim:${params.programId}:${m.departmentId}:${m.userId}:${digest}`,
        message: renderLeaderActionNoticeMessage({
          leaderName: m.user.name,
          kind: 'PRELIMINARY_SCHEDULE',
          departmentName: m.department.name,
          programTitle: entry.title,
          count: entry.ids.length,
          actionUrl,
        }),
      });
    }
  } catch (err) {
    console.error('Erro ao avisar líderes sobre escala preliminar:', err instanceof Error ? err.message : err);
  }
}

const RESET_VALID_MINUTES = 30; // Regra 10: link de uso único, expira em 30 minutos

/**
 * Item 6: entrega o link de redefinição de senha por e-mail. Resposta HTTP continua neutra: a rota
 * só chama isto quando há token. O token existe apenas dentro do link enviado (nunca em log).
 * Sem dedupeKey de propósito: cada pedido gera um token novo e o limite diário protege contra abuso.
 */
export async function notifyPasswordReset(params: { email: string; rawToken: string }): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { email: params.email.toLowerCase().trim() } });
    if (!user || user.status !== 'ACTIVE') return;
    const baseUrl = getBaseUrl();
    // Link de conta: somente por e-mail (nunca WhatsApp/SMS/push), ignorando o canal preferido.
    // O opt-out de e-mail continua respeitado (decisão pendente: ver docs/tech-debt.md).
    await sendEventNotice({
      user,
      event: 'ACCOUNT',
      forcedChannel: 'email',
      message: renderPasswordResetMessage({
        userName: user.name,
        resetUrl: `${baseUrl}/redefinir-senha?token=${params.rawToken}`,
        validMinutes: RESET_VALID_MINUTES,
      }),
    });
  } catch (err) {
    // Mensagem do erro apenas; nunca o token
    console.error('Erro ao enviar e-mail de redefinição de senha:', err instanceof Error ? err.message : err);
  }
}

/**
 * Item 6: convite para membros criados manualmente/importados (senha aleatória oculta). Reusa o
 * fluxo de reset (mesmo token, 30 min). Só para usuários ACTIVE; um convite por usuário.
 */
export async function notifyMemberInvite(params: {
  email: string;
  churchName?: string | null;
}): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { email: params.email.toLowerCase().trim() } });
    if (!user || user.status !== 'ACTIVE') return;

    const key = `member-invite:${user.id}`;
    const held = await prisma.notificationLog.findUnique({ where: { dedupeKey: key }, select: { id: true } });
    if (held) return; // evita emitir novo token (que revoga o anterior) se o convite já saiu

    const baseUrl = getBaseUrl();
    await sendEventNotice({
      user,
      event: 'ACCOUNT',
      forcedChannel: 'email',
      dedupeKey: key,
      message: async () => {
        const reset = await requestPasswordResetToken({ email: user.email });
        if (!reset.rawToken) throw new Error('Token de definição de senha não gerado.');
        return renderMemberInviteMessage({
          userName: user.name,
          churchName: params.churchName,
          setPasswordUrl: `${baseUrl}/redefinir-senha?token=${reset.rawToken}`,
          forgotPasswordUrl: `${baseUrl}/esqueci-senha`,
          validMinutes: RESET_VALID_MINUTES,
        });
      },
    });
  } catch (err) {
    console.error('Erro ao enviar convite de acesso:', err instanceof Error ? err.message : err);
  }
}

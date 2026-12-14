import {
  RenderedMessage,
  formatScheduleDateTimePtBr,
  wrapEmailHtmlLayout,
} from './message-templates.js';

/**
 * Alerta de vaga aberta (OPEN_SLOT) para gestores de departamento.
 *
 * Definição de vaga aberta usada pelo cron: slot futuro com menos escalas ativas (PENDING ou
 * CONFIRMED) do que `requiredCount`. Não é idêntica à do aba "Vagas abertas" de /escalas, que também
 * considera aberto o slot com alguma escala recusada (DECLINED). Em ambos, PENDING_APPROVAL
 * não conta como escala ativa.
 * Janela de alerta: slot que começa nas próximas `OPEN_SLOT_ALERT_WINDOW_HOURS` horas (7 dias,
 * o mesmo horizonte do lembrete D-7). Cada par (slot, gestor) é avisado uma única vez.
 */
export const OPEN_SLOT_ALERT_WINDOW_HOURS = 168;

export type DedupableReminderKind = 'D7' | 'D2' | 'D1';

/** Chave de idempotência de um lembrete: no máximo um envio bem-sucedido por (tipo, escala). */
export function buildReminderDedupeKey(kind: DedupableReminderKind, assignmentId: string): string {
  return `reminder:${kind}:${assignmentId}`;
}

/** Chave de idempotência de um alerta de vaga aberta: um por (slot, gestor). */
export function buildOpenSlotDedupeKey(slotId: string, managerUserId: string): string {
  return `open-slot:${slotId}:${managerUserId}`;
}

export interface OpenSlotCandidate {
  slotId: string;
  startsAt: Date | string;
  endsAt: Date | string;
  requiredCount: number;
  /** Escalas PENDING + CONFIRMED já atribuídas ao slot. */
  activeAssignmentsCount: number;
  departmentId: string;
  departmentName: string;
  /** Igreja dona do departamento; sem igreja o slot é ignorado (sem escopo seguro). */
  churchId: string | null;
  programTitle: string;
  slotTitle: string;
  functionName?: string | null;
}

export interface OpenSlotManager {
  userId: string;
  name: string;
  email: string;
  phonePrimary?: string | null;
  preferredChannel: 'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS';
  optOutWhatsapp: boolean;
  optOutEmail: boolean;
  optOutPush: boolean;
  optOutSms: boolean;
  status: string;
  churchId: string | null;
  /** Departamento em que o usuário é gestor. */
  departmentId: string;
}

export interface PendingOpenSlotAlert {
  slot: OpenSlotCandidate;
  manager: OpenSlotManager;
  missingCount: number;
  dedupeKey: string;
}

/**
 * Função pura: decide quem deve receber alerta de vaga aberta agora.
 * - só slots dentro da janela (futuros e a até 168 h) com vaga faltando;
 * - só gestores ativos do mesmo departamento e da mesma igreja do slot (nunca cruza igrejas);
 * - ignora pares cujo dedupeKey já consta em `alreadyNotifiedKeys` (envio bem-sucedido anterior).
 */
export function identifyPendingOpenSlotAlerts(
  slots: OpenSlotCandidate[],
  managers: OpenSlotManager[],
  alreadyNotifiedKeys: Iterable<string>,
  referenceDate: Date | string = new Date()
): PendingOpenSlotAlert[] {
  const notified = new Set(alreadyNotifiedKeys);
  const nowMs = new Date(referenceDate).getTime();
  const limitMs = nowMs + OPEN_SLOT_ALERT_WINDOW_HOURS * 60 * 60 * 1000;
  const result: PendingOpenSlotAlert[] = [];
  const seen = new Set<string>();

  for (const slot of slots) {
    const startMs = new Date(slot.startsAt).getTime();
    if (!(startMs > nowMs && startMs <= limitMs)) continue;

    const missingCount = slot.requiredCount - slot.activeAssignmentsCount;
    if (missingCount <= 0) continue;
    if (!slot.churchId) continue;

    for (const manager of managers) {
      if (manager.status !== 'ACTIVE') continue;
      if (manager.departmentId !== slot.departmentId) continue;
      if (manager.churchId !== slot.churchId) continue;

      const dedupeKey = buildOpenSlotDedupeKey(slot.slotId, manager.userId);
      if (notified.has(dedupeKey) || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      result.push({ slot, manager, missingCount, dedupeKey });
    }
  }

  return result;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Mensagem pt-BR (sem exclamações) para o gestor sobre vaga aberta. */
export function renderOpenSlotAlertMessage(options: {
  managerName: string;
  departmentName: string;
  programTitle: string;
  slotTitle: string;
  functionName?: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
  missingCount: number;
  openSlotsUrl: string;
}): RenderedMessage {
  const firstName = options.managerName.trim().split(' ')[0] || options.managerName;
  const { dateStr, timeStr } = formatScheduleDateTimePtBr(options.startsAt, options.endsAt);
  const role = options.functionName || options.slotTitle;
  const vagas =
    options.missingCount === 1 ? 'Falta 1 pessoa' : `Faltam ${options.missingCount} pessoas`;

  const subject = `Vaga em aberto em ${options.departmentName}: ${options.programTitle}`;
  const bodyText = [
    `Olá, ${firstName}.`,
    '',
    `${vagas} em ${options.departmentName} (${role}) no programa "${options.programTitle}", ${dateStr}, ${timeStr}.`,
    'Ainda não há voluntário suficiente confirmado ou pendente para esta vaga.',
    '',
    `Veja as sugestões de voluntários disponíveis: ${options.openSlotsUrl}`,
  ].join('\n');

  const dept = escapeHtml(options.departmentName);
  const program = escapeHtml(options.programTitle);
  const bodyHtml = wrapEmailHtmlLayout({
    title: escapeHtml(subject),
    previewText: `${vagas} em ${dept}`,
    contentHtml: `
      <h2 style="color: #B45309; font-size: 20px; margin-top: 0; margin-bottom: 16px;">Vaga em aberto</h2>
      <p style="margin: 0 0 12px 0;">Olá, <strong>${escapeHtml(firstName)}</strong>.</p>
      <p style="margin: 0 0 12px 0;">${vagas} em <strong>${dept}</strong> (${escapeHtml(role)}) no programa <strong>${program}</strong>, ${escapeHtml(dateStr)}, ${escapeHtml(timeStr)}.</p>
      <p style="margin: 20px 0;">
        <a href="${options.openSlotsUrl}" class="btn" style="display: inline-block; padding: 12px 24px; background-color: #B45309; color: #FFFFFF; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">Ver vagas em aberto</a>
      </p>
    `,
  });

  return {
    subject,
    title: subject,
    bodyText,
    bodyHtml,
    actionUrl: options.openSlotsUrl,
    actionText: 'Ver vagas em aberto',
  };
}

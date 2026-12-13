import {
  RenderedMessage,
  formatScheduleDateTimePtBr,
  wrapEmailHtmlLayout,
} from './message-templates.js';

/**
 * Mensagens transacionais de eventos (atribuição, aprovação, trocas, avisos à liderança,
 * recuperação de senha e convite). Sem PII além do necessário: nunca incluem e-mail, telefone,
 * motivo de rejeição de gestor nem notas internas. Todo texto dinâmico é escapado no HTML.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName.trim() || 'Voluntário(a)';
}

interface EventNoticeOptions {
  recipientName: string;
  subject: string;
  heading: string;
  /** Parágrafos em texto puro (escapados no HTML). */
  paragraphs: string[];
  /** Linhas "Rótulo: valor" exibidas em destaque. */
  details?: { label: string; value: string }[];
  actionUrl?: string;
  actionText?: string;
  /** Texto exibido após o botão (ex.: validade do link). */
  footnote?: string;
}

function renderEventNotice(options: EventNoticeOptions): RenderedMessage {
  const name = firstName(options.recipientName);
  const details = options.details ?? [];

  const bodyText = [
    `Olá, ${name}!`,
    '',
    ...options.paragraphs,
    ...(details.length > 0 ? ['', ...details.map((d) => `${d.label}: ${d.value}`)] : []),
    ...(options.actionUrl ? ['', `${options.actionText ?? 'Acesse'}: ${options.actionUrl}`] : []),
    ...(options.footnote ? ['', options.footnote] : []),
  ].join('\n');

  const detailsHtml =
    details.length > 0
      ? `<div style="background-color: #F1F5F9; border-left: 4px solid #0F4C5C; padding: 14px 18px; border-radius: 6px; margin: 16px 0;">${details
          .map(
            (d) =>
              `<p style="margin: 4px 0;"><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</p>`
          )
          .join('')}</div>`
      : '';

  const actionHtml = options.actionUrl
    ? `<p style="margin: 20px 0;"><a href="${escapeHtml(options.actionUrl)}" class="btn" style="display: inline-block; padding: 12px 24px; background-color: #0F4C5C; color: #FFFFFF; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">${escapeHtml(options.actionText ?? 'Abrir')}</a></p>`
    : '';

  const contentHtml = `
    <h2 style="color: #0F4C5C; font-size: 20px; margin-top: 0; margin-bottom: 16px;">${escapeHtml(options.heading)}</h2>
    <p style="margin: 0 0 12px 0;">Olá, <strong>${escapeHtml(name)}</strong>!</p>
    ${options.paragraphs.map((p) => `<p style="margin: 0 0 12px 0;">${escapeHtml(p)}</p>`).join('')}
    ${detailsHtml}
    ${actionHtml}
    ${options.footnote ? `<p style="margin: 12px 0 0 0; color: #475569; font-size: 13px;">${escapeHtml(options.footnote)}</p>` : ''}
  `;

  return {
    subject: options.subject,
    title: options.subject,
    bodyText,
    bodyHtml: wrapEmailHtmlLayout({
      title: escapeHtml(options.subject),
      previewText: options.heading,
      contentHtml,
    }),
    actionUrl: options.actionUrl,
    actionText: options.actionText,
  };
}

interface SlotInfo {
  programTitle: string;
  departmentName: string;
  functionName?: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
}

function slotDetails(slot: SlotInfo): { label: string; value: string }[] {
  const { dateStr, timeStr } = formatScheduleDateTimePtBr(slot.startsAt, slot.endsAt);
  return [
    { label: 'Programa', value: slot.programTitle },
    { label: 'Departamento', value: slot.functionName ? `${slot.departmentName} (${slot.functionName})` : slot.departmentName },
    { label: 'Data', value: dateStr },
    { label: 'Horário', value: timeStr },
  ];
}

/** Voluntário escalado manualmente ou com escala preliminar aprovada. */
export function renderAssignmentNoticeMessage(
  options: SlotInfo & { volunteerName: string; confirmationUrl: string; reason: 'ASSIGNED' | 'APPROVED' }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.volunteerName,
    subject: `Você foi escalado(a): ${options.programTitle}`,
    heading: 'Você foi escalado(a)',
    paragraphs: [
      options.reason === 'APPROVED'
        ? 'A escala foi aprovada pela liderança e você está escalado(a) no programa abaixo.'
        : 'A liderança do departamento escalou você no programa abaixo.',
      'Por favor, confirme sua presença pelo botão. Se não puder comparecer, informe o quanto antes.',
    ],
    details: slotDetails(options),
    actionUrl: options.confirmationUrl,
    actionText: 'Confirmar presença',
  });
}

/** Líder avisado de que há programas recorrentes ou escala preliminar aguardando ação. */
export function renderLeaderActionNoticeMessage(options: {
  leaderName: string;
  kind: 'RECURRING_PROGRAMS' | 'PRELIMINARY_SCHEDULE';
  departmentName: string;
  programTitle: string;
  count: number;
  actionUrl: string;
}): RenderedMessage {
  const isPrelim = options.kind === 'PRELIMINARY_SCHEDULE';
  return renderEventNotice({
    recipientName: options.leaderName,
    subject: isPrelim
      ? `Escala preliminar aguardando sua aprovação: ${options.departmentName}`
      : `Novos programas recorrentes: ${options.departmentName}`,
    heading: isPrelim ? 'Escala preliminar para revisar' : 'Novos programas para planejar',
    paragraphs: [
      isPrelim
        ? `Uma escala preliminar do departamento ${options.departmentName} para "${options.programTitle}" aguarda sua revisão e aprovação (${options.count} escala(s)).`
        : `Foram criados ${options.count} programa(s) recorrente(s) "${options.programTitle}" que incluem o departamento ${options.departmentName}. Acesse o sistema para planejar a escala da sua equipe.`,
    ],
    actionUrl: options.actionUrl,
    actionText: isPrelim ? 'Revisar aprovações' : 'Planejar escalas',
  });
}

/** Pedido de troca aberto (sem alvo definido): convite a colegas elegíveis. */
export function renderSwapOpenRequestNoticeMessage(
  options: SlotInfo & { colleagueName: string; requesterName: string; swapsUrl: string }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.colleagueName,
    subject: `Pedido de troca aberto em ${options.departmentName}`,
    heading: 'Um colega precisa de troca',
    paragraphs: [
      `${options.requesterName} abriu um pedido de troca e você pode assumir essa escala. O primeiro a aceitar segue para a aprovação da liderança.`,
    ],
    details: slotDetails(options),
    actionUrl: options.swapsUrl,
    actionText: 'Ver pedidos de troca',
  });
}

/** O colega respondeu ao pedido: avisa o solicitante. */
export function renderSwapResponseNoticeMessage(
  options: SlotInfo & { requesterName: string; targetName: string; accepted: boolean; swapsUrl: string }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.requesterName,
    subject: options.accepted
      ? `${options.targetName} aceitou sua troca`
      : `${options.targetName} recusou sua troca`,
    heading: options.accepted ? 'Troca aceita pelo colega' : 'Troca recusada pelo colega',
    paragraphs: [
      options.accepted
        ? `${options.targetName} aceitou assumir sua escala. O pedido agora aguarda a aprovação da liderança; até lá, a escala continua sendo sua.`
        : `${options.targetName} não poderá assumir sua escala. Você pode abrir um novo pedido de troca para outro colega.`,
    ],
    details: slotDetails(options),
    actionUrl: options.swapsUrl,
    actionText: 'Ver pedidos de troca',
  });
}

/** Troca aceita pelo colega: gestores do departamento precisam aprovar. */
export function renderSwapPendingManagerNoticeMessage(
  options: SlotInfo & { managerName: string; requesterName: string; targetName: string; approvalsUrl: string }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.managerName,
    subject: `Troca aguardando aprovação em ${options.departmentName}`,
    heading: 'Troca para aprovar',
    paragraphs: [
      `${options.requesterName} e ${options.targetName} combinaram uma troca de escala que aguarda a decisão da liderança.`,
    ],
    details: slotDetails(options),
    actionUrl: options.approvalsUrl,
    actionText: 'Revisar troca',
  });
}

/** Troca recusada pela liderança (sem expor notas do gestor). */
export function renderSwapRejectedNoticeMessage(
  options: SlotInfo & { recipientName: string; role: 'REQUESTER' | 'TARGET'; scheduleUrl: string }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.recipientName,
    subject: 'Troca de escala não aprovada',
    heading: 'Troca não aprovada',
    paragraphs: [
      options.role === 'REQUESTER'
        ? 'A liderança não aprovou a troca solicitada. A escala continua sendo sua; em caso de dúvida, fale com a liderança do departamento.'
        : 'A liderança não aprovou a troca da qual você participaria. Sua escala permanece como estava.',
    ],
    details: slotDetails(options),
    actionUrl: options.scheduleUrl,
    actionText: 'Ver minha escala',
  });
}

/** Solicitante cancelou o pedido: avisa o colega alvo. */
export function renderSwapCancelledNoticeMessage(
  options: SlotInfo & { targetName: string; requesterName: string; swapsUrl: string }
): RenderedMessage {
  return renderEventNotice({
    recipientName: options.targetName,
    subject: 'Pedido de troca cancelado',
    heading: 'Pedido de troca cancelado',
    paragraphs: [`${options.requesterName} cancelou o pedido de troca. Nenhuma ação é necessária.`],
    details: slotDetails(options),
    actionUrl: options.swapsUrl,
    actionText: 'Ver pedidos de troca',
  });
}

/** Link de redefinição de senha (uso único, 30 minutos). O token só existe dentro do link. */
export function renderPasswordResetMessage(options: {
  userName: string;
  resetUrl: string;
  validMinutes: number;
}): RenderedMessage {
  return renderEventNotice({
    recipientName: options.userName,
    subject: 'Redefinição de senha no Revezo',
    heading: 'Redefina sua senha',
    paragraphs: [
      'Recebemos um pedido para redefinir a senha da sua conta. Use o botão abaixo para criar uma nova senha.',
      'Se você não fez esse pedido, ignore esta mensagem: sua senha atual continua valendo.',
    ],
    actionUrl: options.resetUrl,
    actionText: 'Criar nova senha',
    footnote: `O link é de uso único e expira em ${options.validMinutes} minutos.`,
  });
}

/** Convite para quem foi cadastrado pela liderança (senha ainda não definida). */
export function renderMemberInviteMessage(options: {
  userName: string;
  churchName?: string | null;
  setPasswordUrl: string;
  forgotPasswordUrl: string;
  validMinutes: number;
}): RenderedMessage {
  const where = options.churchName ? ` de ${options.churchName}` : '';
  return renderEventNotice({
    recipientName: options.userName,
    subject: 'Seu acesso ao Revezo',
    heading: 'Bem-vindo(a) ao Revezo',
    paragraphs: [
      `A liderança cadastrou você no Revezo${where}, o sistema de escalas de voluntários. Defina sua senha para acessar.`,
    ],
    actionUrl: options.setPasswordUrl,
    actionText: 'Definir minha senha',
    footnote: `O link é de uso único e expira em ${options.validMinutes} minutos. Se expirar, use "Esqueci minha senha" em ${options.forgotPasswordUrl}.`,
  });
}

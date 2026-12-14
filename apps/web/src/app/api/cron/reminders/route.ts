import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { prisma, createConfirmationTokenWithAudit } from '@revezo/db';
import {
  identifyPendingReminders,
  renderReminderMessage,
  buildReminderDedupeKey,
  buildOpenSlotDedupeKey,
  identifyPendingOpenSlotAlerts,
  renderOpenSlotAlertMessage,
  OPEN_SLOT_ALERT_WINDOW_HOURS,
  OpenSlotCandidate,
  OpenSlotManager,
  AssignmentForReminder,
  ExistingNotificationLog,
} from '@revezo/domain';
import { notificationDispatcher } from '@/services/notifications/dispatcher';
import { getBaseUrl } from '@/services/notifications/event-notifications';
import { STATUS_ESCALA_ATIVA, vagasFaltantes } from '@/lib/vagas-abertas';

export const maxDuration = 60;

/**
 * Cron diário de lembretes (D-7, D-2, D-1) e alerta de vaga aberta (OPEN_SLOT) aos gestores.
 *
 * Dois agendadores independentes chamam esta rota (Vercel Cron às 11:00 UTC e GitHub Actions às
 * 11:30 UTC) e isso é seguro: a idempotência é garantida NO BANCO (ADR-022). Cada envio reserva
 * uma `dedupeKey` única em NotificationLog antes de sair por qualquer canal; execuções
 * concorrentes ou repetidas perdem a reserva (P2002) e não enviam. Não remover nenhum agendador.
 */

/**
 * Vaga aberta = slot futuro, dentro da janela de alerta, com menos escalas ativas (PENDING ou
 * CONFIRMED) que `requiredCount`; escalas ativas e "faltam N" vêm de `@/lib/vagas-abertas`, o
 * critério único da web. Alerta só quando falta gente: o painel de vagas também lista a parte já
 * completa que teve desmarcação (DECLINED), mas não há ninguém a avisar nesse caso.
 * Avisa só gestores ativos do departamento, da mesma igreja do departamento. Regras puras em
 * `@revezo/domain`.
 */
async function processOpenSlotAlerts(baseUrl: string, now: Date) {
  const summary = { processed: 0, successCount: 0, failureCount: 0, skippedDuplicateCount: 0 };
  try {
    const windowEnd = new Date(now.getTime() + OPEN_SLOT_ALERT_WINDOW_HOURS * 60 * 60 * 1000);
    const slots = await prisma.programSlot.findMany({
      where: {
        startsAt: { gt: now, lte: windowEnd },
        department: { churchId: { not: null } },
      },
      include: {
        program: true,
        department: true,
        function: true,
        assignments: { where: { status: { in: [...STATUS_ESCALA_ATIVA] } }, select: { id: true } },
      },
    });

    const candidates: OpenSlotCandidate[] = slots
      .filter((s) => vagasFaltantes(s.requiredCount, s.assignments.length) > 0)
      .map((s) => ({
        slotId: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        requiredCount: s.requiredCount,
        activeAssignmentsCount: s.assignments.length,
        departmentId: s.departmentId,
        departmentName: s.department.name,
        churchId: s.department.churchId,
        programTitle: s.program.title,
        slotTitle: s.title,
        functionName: s.function?.name,
      }));
    if (candidates.length === 0) return summary;

    const departmentIds = [...new Set(candidates.map((c) => c.departmentId))];
    const memberships = await prisma.departmentMember.findMany({
      where: { departmentId: { in: departmentIds }, role: 'MANAGER', user: { status: 'ACTIVE' } },
      include: { user: true },
    });
    const managers: OpenSlotManager[] = memberships.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      phonePrimary: m.user.phonePrimary,
      preferredChannel: m.user.preferredChannel as OpenSlotManager['preferredChannel'],
      optOutWhatsapp: m.user.optOutWhatsapp,
      optOutEmail: m.user.optOutEmail,
      optOutPush: m.user.optOutPush,
      optOutSms: m.user.optOutSms,
      status: m.user.status,
      churchId: m.user.churchId,
      departmentId: m.departmentId,
    }));

    // Chaves já detidas (enviadas ou em andamento): pré-filtro; a garantia final é o índice único.
    const possibleKeys = candidates.flatMap((c) =>
      managers
        .filter((m) => m.departmentId === c.departmentId)
        .map((m) => buildOpenSlotDedupeKey(c.slotId, m.userId))
    );
    const heldKeys = await prisma.notificationLog.findMany({
      where: { dedupeKey: { in: possibleKeys } },
      select: { dedupeKey: true },
    });
    const pending = identifyPendingOpenSlotAlerts(
      candidates,
      managers,
      heldKeys.map((k) => k.dedupeKey as string),
      now
    );
    summary.processed = pending.length;

    for (const alert of pending) {
      try {
        const message = renderOpenSlotAlertMessage({
          managerName: alert.manager.name,
          departmentName: alert.slot.departmentName,
          programTitle: alert.slot.programTitle,
          slotTitle: alert.slot.slotTitle,
          functionName: alert.slot.functionName,
          startsAt: alert.slot.startsAt,
          endsAt: alert.slot.endsAt,
          missingCount: alert.missingCount,
          openSlotsUrl: `${baseUrl}/escalas?aba=vagas`,
        });
        const res = await notificationDispatcher.dispatch({
          recipient: {
            userId: alert.manager.userId,
            name: alert.manager.name,
            email: alert.manager.email,
            phonePrimary: alert.manager.phonePrimary,
            preferredChannel: alert.manager.preferredChannel,
            optOutWhatsapp: alert.manager.optOutWhatsapp,
            optOutEmail: alert.manager.optOutEmail,
            optOutPush: alert.manager.optOutPush,
            optOutSms: alert.manager.optOutSms,
          },
          message,
          kind: 'OPEN_SLOT',
          dedupeKey: alert.dedupeKey,
        });
        if (res.duplicate) summary.skippedDuplicateCount++;
        else if (res.success) summary.successCount++;
        else summary.failureCount++;
      } catch (err) {
        summary.failureCount++;
        console.error('Erro ao enviar alerta de vaga aberta:', err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    // Falha no alerta de vagas não pode derrubar os lembretes já processados
    console.error('Erro ao processar alertas de vaga aberta:', err instanceof Error ? err.message : err);
  }
  return summary;
}

async function handleReminders(request: Request) {
  try {
    // 1. Validação de segurança via CRON_SECRET com proteção contra timing attack e fail-closed
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET?.trim();

    if (process.env.NODE_ENV === 'production') {
      if (!cronSecret) {
        console.error('[cron/reminders] segredo do agendador ausente em produção.');
        return NextResponse.json(
          { success: false, error: 'Rotina não configurada no servidor.' },
          { status: 500 }
        );
      }
      const expectedToken = `Bearer ${cronSecret}`;
      const provided = authHeader || '';
      const bufA = Buffer.from(provided);
      const bufB = Buffer.from(expectedToken);
      const isValid = bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
      if (!isValid) {
        return NextResponse.json({ success: false, error: 'Acesso não autorizado' }, { status: 401 });
      }
    } else if (cronSecret && authHeader) {
      const expectedToken = `Bearer ${cronSecret}`;
      const bufA = Buffer.from(authHeader);
      const bufB = Buffer.from(expectedToken);
      const isValid = bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
      if (!isValid) {
        return NextResponse.json({ success: false, error: 'Acesso não autorizado' }, { status: 401 });
      }
    }

    // URL base vem da configuração (APP_URL), nunca do header Host: ele é controlável por quem chama
    // e entraria nos links de confirmação enviados aos voluntários (host header injection).
    const baseUrl = getBaseUrl();

    const now = new Date();
    // Janela de até 9 dias à frente para cobrir D-7 com folga
    const nineDaysAhead = new Date(now.getTime() + 9 * 24 * 60 * 60 * 1000);

    // 2. Busca escalas futuras que possam se enquadrar nas janelas de lembrete
    const assignments = await prisma.assignment.findMany({
      where: {
        status: { in: ['PENDING', 'CONFIRMED'] },
        slot: {
          startsAt: {
            gte: now,
            lte: nineDaysAhead,
          },
        },
      },
      include: {
        user: true,
        slot: {
          include: {
            program: true,
            department: true,
            function: true,
          },
        },
        logs: true,
      },
    });

    // 3. Monta listas para o motor puro de cálculo de lembretes
    const domainAssignments: AssignmentForReminder[] = assignments.map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.user.name,
      userEmail: a.user.email,
      userPhonePrimary: a.user.phonePrimary,
      preferredChannel: a.user.preferredChannel as any,
      optOutWhatsapp: a.user.optOutWhatsapp,
      optOutEmail: a.user.optOutEmail,
      optOutPush: a.user.optOutPush,
      optOutSms: a.user.optOutSms,
      startsAt: a.slot.startsAt,
      endsAt: a.slot.endsAt,
      status: a.status as any,
      programTitle: a.slot.program.title,
      departmentName: a.slot.department.name,
      functionName: a.slot.function?.name,
    }));

    const allSentLogs: ExistingNotificationLog[] = assignments.flatMap((a) =>
      a.logs.map((l) => ({
        assignmentId: a.id,
        kind: l.kind as any,
        success: l.success,
      }))
    );

    const pendingReminders = identifyPendingReminders(domainAssignments, allSentLogs, now);

    let successCount = 0;
    let failureCount = 0;
    let skippedDuplicateCount = 0;
    const results: { assignmentId: string; kind: string; success: boolean; channel?: string; error?: string }[] = [];

    // 4. Busca configurações da igreja uma única vez para o lote (evita N+1 no loop de tokens)
    let churchName = 'Nossa Igreja';
    if (pendingReminders.length > 0) {
      try {
        const settings = await prisma.churchSettings?.findFirst?.();
        if (settings?.name) {
          churchName = settings.name;
        }
      } catch {
        // Fallback seguro para testes que não mockam churchSettings
      }
    }

    // 5. Executa os disparos pendentes
    for (const item of pendingReminders) {
      try {
        // Gera token de confirmação seguro
        const tokenRes = await createConfirmationTokenWithAudit({
          assignmentId: item.assignment.id,
          maxDays: 7,
          baseUrl,
          churchName,
          actorId: 'SYSTEM_CRON',
        });

        const confirmationUrl = `${baseUrl}/confirmar/${tokenRes.rawToken}`;

        const message = renderReminderMessage({
          volunteerName: item.assignment.userName,
          programTitle: item.assignment.programTitle,
          departmentName: item.assignment.departmentName,
          functionName: item.assignment.functionName,
          startsAt: item.assignment.startsAt,
          endsAt: item.assignment.endsAt,
          confirmationUrl,
          kind: item.kind,
          isAlreadyConfirmed: item.assignment.status === 'CONFIRMED',
        });

        const dispatchResult = await notificationDispatcher.dispatch({
          recipient: {
            userId: item.assignment.userId,
            name: item.assignment.userName,
            email: item.assignment.userEmail,
            phonePrimary: item.assignment.userPhonePrimary,
            preferredChannel: item.assignment.preferredChannel,
            optOutWhatsapp: item.assignment.optOutWhatsapp,
            optOutEmail: item.assignment.optOutEmail,
            optOutPush: item.assignment.optOutPush,
            optOutSms: item.assignment.optOutSms,
          },
          message,
          assignmentId: item.assignment.id,
          kind: item.kind,
          dedupeKey: buildReminderDedupeKey(item.kind, item.assignment.id),
        });

        if (dispatchResult.duplicate) {
          // Outra execução já enviou (ou está enviando) este lembrete
          skippedDuplicateCount++;
          continue;
        }

        if (dispatchResult.success) {
          successCount++;
        } else {
          failureCount++;
        }

        results.push({
          assignmentId: item.assignment.id,
          kind: item.kind,
          success: dispatchResult.success,
          channel: dispatchResult.channel,
          error: dispatchResult.error,
        });
      } catch (err: unknown) {
        failureCount++;
        console.error('Erro ao processar envio de lembrete:', err instanceof Error ? err.message : err);
        results.push({
          assignmentId: item.assignment.id,
          kind: item.kind,
          success: false,
          error: 'Erro ao processar envio',
        });
      }
    }

    // 6. Alertas de vaga aberta para os gestores (uma vez por vaga e gestor)
    const openSlots = await processOpenSlotAlerts(baseUrl, now);

    return NextResponse.json({
      success: true,
      processed: pendingReminders.length,
      successCount,
      failureCount,
      skippedDuplicateCount,
      results,
      openSlots,
    });
  } catch (err: unknown) {
    console.error('Erro na rota de cron de lembretes:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao disparar lembretes' },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleReminders(request);
}

export async function POST(request: Request) {
  return handleReminders(request);
}


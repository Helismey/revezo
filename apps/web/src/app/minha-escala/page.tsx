import React from 'react';
import { prisma } from '@revezo/db';
import { detectVolunteerOverload } from '@revezo/domain';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { countReceivedSwaps } from '@/lib/trocas-recebidas';
import { countNaoConfirmadasFuturas } from '@/lib/minha-escala-pendencias';
import { ordenarEscalasProximasPrimeiro } from '@/lib/ordenacao-agenda';
import { redirect } from 'next/navigation';

import { CalendarSubscriptionButton } from '@/components/CalendarSubscriptionButton';
import { HandsPraying } from '@/components/Icons';
import { confirmAssignmentWithResult, declineAssignmentWithResult } from '../_actions/assignment-actions';
import { MinhaEscalaClient, VolunteerAssignmentItem } from './MinhaEscalaClient';
import { MinhaEscalaAbas } from './MinhaEscalaAbas';
import { resolveEscalaSelecionada, resolveMinhaEscalaAba, resolveTrocasSub } from './abas';
import TrocasClient from './TrocasClient';
import { findMyFutureAssignments, loadTrocasTabData } from './trocas-dados';
import { DisponibilidadeClient } from '../disponibilidade/DisponibilidadeClient';

export default async function MinhaEscalaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, userContext, { activeChurch }] = await Promise.all([
    getSession(),
    getCurrentUserContext(),
    getActiveChurchContext(),
  ]);
  if (!session || !userContext) {
    redirect('/login');
  }

  const query = await searchParams;
  const departmentIds = userContext.departmentMemberships.map((m) => m.departmentId);

  // Pendências de cada aba (contagens baratas, sempre exibidas): escalas futuras não confirmadas e
  // trocas recebidas aguardando resposta. Definem também a aba inicial quando não há `?aba`.
  const [naoConfirmadas, trocasRecebidas] = await Promise.all([
    countNaoConfirmadasFuturas(session.userId),
    countReceivedSwaps(session.userId, departmentIds),
  ]);

  const aba = resolveMinhaEscalaAba(query.aba, { naoConfirmadas, trocasRecebidas });

  const cabecalho = (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Minha Escala</h1>
          <p className="meta-text mt-1">
            {aba === 'disponibilidade'
              ? 'Informe seus dias preferidos e registre períodos de ausência para auxiliar na montagem das escalas.'
              : aba === 'trocas'
                ? 'Peça troca de uma escala, responda pedidos de colegas e acompanhe suas solicitações.'
                : 'Confira seus compromissos no calendário, confirme sua presença ou avise sobre imprevistos.'}
          </p>
        </div>

        {aba === 'escalas' && <CalendarSubscriptionButton />}
      </div>

      <MinhaEscalaAbas ativa={aba} naoConfirmadas={naoConfirmadas} trocasRecebidas={trocasRecebidas} />
    </div>
  );

  // Os dados de trocas (colegas elegíveis e listas) só são carregados quando a aba está ativa.
  if (aba === 'trocas') {
    const myFutureAssignments = await findMyFutureAssignments(session.userId);
    // `?escala=ID` só vale se for uma escala futura do próprio usuário; senão é ignorado.
    const escalaSelecionada = resolveEscalaSelecionada(
      query.escala,
      myFutureAssignments.map((a) => a.id),
    );
    const dados = await loadTrocasTabData({
      userId: session.userId,
      departmentIds,
      activeChurchId: activeChurch?.id,
      myFutureAssignments,
    });

    return (
      <div className="space-y-6">
        {cabecalho}
        <TrocasClient
          key={escalaSelecionada ?? 'sem-escala'}
          userId={session.userId}
          initialTab={resolveTrocasSub(query.sub)}
          initialAssignmentId={escalaSelecionada}
          myFutureAssignments={dados.myFutureAssignments}
          potentialTargets={dados.potentialTargets}
          initialSwaps={dados.initialSwaps}
        />
      </div>
    );
  }

  // Os dados de disponibilidade só são carregados quando a aba está ativa.
  if (aba === 'disponibilidade') {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      include: { availabilities: true },
    });
    if (!user) {
      redirect('/login');
    }

    const preferredWeekdays = user.availabilities
      .filter((a) => a.kind === 'PREFERRED_WEEKDAY' && typeof a.weekday === 'number')
      .map((a) => a.weekday as number)
      .sort((a, b) => a - b);

    const unavailablePeriods = user.availabilities
      .filter((a) => a.kind === 'UNAVAILABLE_PERIOD' && a.from && a.to)
      .map((a) => ({ id: a.id, from: a.from!.toISOString(), to: a.to!.toISOString() }))
      .sort((a, b) => new Date(a.from).getTime() - new Date(b.from).getTime());

    return (
      <div className="space-y-6">
        {cabecalho}
        <DisponibilidadeClient
          initialPreferredWeekdays={preferredWeekdays}
          initialUnavailablePeriods={unavailablePeriods}
        />
      </div>
    );
  }

  // Não exibe atribuições em PENDING_APPROVAL para o voluntário até a aprovação do líder de departamento
  const assignmentsDoBanco = await prisma.assignment.findMany({
    where: {
      userId: session.userId,
      status: { not: 'PENDING_APPROVAL' },
    },
    include: {
      slot: {
        include: {
          department: true,
          function: true,
          program: true,
        },
      },
    },
    orderBy: {
      slot: {
        startsAt: 'desc',
      },
    },
  });

  // Próximas primeiro (da mais próxima à mais distante); as já realizadas vêm depois.
  const assignments = ordenarEscalasProximasPrimeiro(assignmentsDoBanco);

  const overloadAlert = detectVolunteerOverload(
    assignments.map((a) => ({
      id: a.id,
      startsAt: a.slot.startsAt,
      endsAt: a.slot.endsAt,
      status: a.status,
    }))
  );

  // Serializa dados com tipos seguros para o componente cliente
  const serializedAssignments: VolunteerAssignmentItem[] = assignments.map((a) => ({
    id: a.id,
    status: a.status as 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'SUBSTITUTED',
    declinedReason: a.declinedReason,
    slot: {
      id: a.slot.id,
      title: a.slot.title,
      startsAt: a.slot.startsAt.toISOString(),
      endsAt: a.slot.endsAt.toISOString(),
      department: {
        id: a.slot.department.id,
        name: a.slot.department.name,
      },
      function: a.slot.function
        ? {
            id: a.slot.function.id,
            name: a.slot.function.name,
          }
        : null,
      program: {
        id: a.slot.program.id,
        title: a.slot.program.title,
      },
    },
  }));

  return (
    <div className="space-y-6">
      {cabecalho}

      {overloadAlert.isOverloaded && (
        <div className="rounded-surface bg-warning-soft p-4 flex items-start gap-3">
          <HandsPraying size={22} weight="fill" className="text-warning-ink shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-medium text-warning-ink">
              Atenção para o seu descanso
            </h3>
            <p className="meta-text mt-0.5">
              Você serviu em {overloadAlert.consecutiveWeekends} fins de semana seguidos ({overloadAlert.assignmentsIn30Days} escalas no mês). Lembre-se de reservar momentos de descanso e culto com sua família.
            </p>
          </div>
        </div>
      )}

      <MinhaEscalaClient
        assignments={serializedAssignments}
        confirmAction={confirmAssignmentWithResult}
        declineAction={declineAssignmentWithResult}
      />
    </div>
  );
}

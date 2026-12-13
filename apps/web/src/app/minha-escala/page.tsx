import React from 'react';
import { prisma } from '@revezo/db';
import { detectVolunteerOverload } from '@revezo/domain';
import { getSession } from '@/lib/auth-service';
import { redirect } from 'next/navigation';

import { CalendarSubscriptionButton } from '@/components/CalendarSubscriptionButton';
import { HandsPraying } from '@/components/Icons';
import { confirmAssignmentAction, declineAssignmentAction } from '../_actions/assignment-actions';
import { MinhaEscalaClient, VolunteerAssignmentItem } from './MinhaEscalaClient';

export default async function MinhaEscalaPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  // Não exibe atribuições em PENDING_APPROVAL para o voluntário até a aprovação do líder de departamento
  const assignments = await prisma.assignment.findMany({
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Minha Escala</h1>
          <p className="meta-text mt-1">
            Confira seus compromissos no calendário, confirme sua presença ou avise sobre imprevistos.
          </p>
        </div>

        <CalendarSubscriptionButton />
      </div>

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
        confirmAction={confirmAssignmentAction}
        declineAction={declineAssignmentAction}
      />
    </div>
  );
}

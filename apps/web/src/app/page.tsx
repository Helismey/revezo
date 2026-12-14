import React from 'react';
import Link from 'next/link';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { getApprovalCounts } from '@/lib/approvals';
import { confirmAssignmentWithResult, declineAssignmentWithResult } from './_actions/assignment-actions';
import { redirect } from 'next/navigation';
import { CalendarBlank, Warning, ArrowsLeftRight, ChartBar } from '@/components/Icons';
import { AssignmentCardActions } from '@/components/AssignmentCardActions';
import { ESCALAS_ABA_MONTAGEM_URL } from '@/lib/escalas-url';
import { ASSIGNMENTS_PARA_VAGAS, contarPartesComVagaAberta } from '@/lib/vagas-abertas';

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [userContext, churchContext] = await Promise.all([
    getCurrentUserContext(),
    getActiveChurchContext(),
  ]);
  const activeChurchId = churchContext?.activeChurch?.id || userContext?.churchId;
  const now = new Date();

  type AssignmentWithSlot = NonNullable<Awaited<ReturnType<typeof prisma.assignment.findFirst<{
    include: {
      slot: {
        include: {
          department: true;
          function: true;
          program: true;
        };
      };
    };
  }>>>>;

  let nextAssignment: AssignmentWithSlot | null = null;
  let upcomingAssignments: AssignmentWithSlot[] = [];

  // Indicadores de Gestão (para Gestor, Ancião, Pastor e Admin)
  const isManager = userContext?.departmentMemberships.some((m) => m.role === 'MANAGER');
  const isAdmin = userContext?.globalRole === 'ADMIN_MASTER';
  const isPastor = userContext?.globalRole === 'PASTOR';
  const isElder = userContext?.globalRole === 'ELDER';
  const canViewManagement = isAdmin || isPastor || isElder || Boolean(isManager);

  let pendingApprovalsCount = 0;
  let totalActiveMembers = 0;
  let upcomingProgramsCount = 0;
  let openSlotsCount = 0;
  let pendingSwapsCount = 0;

  try {
    const isFullChurchAdmin = isAdmin || isPastor || isElder;
    const managedDeptIds = isFullChurchAdmin
      ? undefined
      : userContext?.departmentMemberships
          .filter((m) => m.role === 'MANAGER')
          .map((m) => m.departmentId);

    // Consolida nextAssignment + upcomingAssignments em 1 única consulta (take: 6)
    // e executa simultaneamente com os contadores de gestão via Promise.all
    const [
      futureUserAssignments,
      approvalCounts,
      membersCount,
      programsCount,
      futureSlots,
    ] = await Promise.all([
      prisma.assignment.findMany({
        where: {
          userId: session.userId,
          status: { in: ['PENDING', 'CONFIRMED'] },
          slot: {
            startsAt: { gte: now },
          },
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
            startsAt: 'asc',
          },
        },
        take: 6,
      }),
      // Cadastros + escalas preliminares + trocas, cada fila no escopo do perfil (mesma regra da central e do menu)
      canViewManagement
        ? getApprovalCounts(userContext, activeChurchId)
        : Promise.resolve(null),
      canViewManagement
        ? prisma.user.count({
            where: {
              status: 'ACTIVE',
              ...(activeChurchId ? { churchId: activeChurchId } : {}),
            },
          })
        : Promise.resolve(0),
      canViewManagement
        ? prisma.program.count({
            where: {
              date: { gte: now },
              ...(activeChurchId ? { churchId: activeChurchId } : {}),
            },
          })
        : Promise.resolve(0),
      canViewManagement
        ? prisma.programSlot.findMany({
            where: {
              startsAt: { gte: now },
              ...(activeChurchId ? { program: { churchId: activeChurchId } } : {}),
              ...(managedDeptIds ? { departmentId: { in: managedDeptIds } } : {}),
            },
            select: {
              startsAt: true,
              requiredCount: true,
              assignments: ASSIGNMENTS_PARA_VAGAS,
            },
          })
        : Promise.resolve([]),
    ]);

    nextAssignment = futureUserAssignments[0] ?? null;
    upcomingAssignments = futureUserAssignments.slice(1, 6);

    if (canViewManagement) {
      pendingApprovalsCount = approvalCounts?.total ?? 0;
      pendingSwapsCount = approvalCounts?.trocas ?? 0;
      totalActiveMembers = membersCount;
      upcomingProgramsCount = programsCount;
      openSlotsCount = contarPartesComVagaAberta(futureSlots, now);
    }
  } catch {
    // Tolerante a falha de banco no teste ou desconexão temporária
  }

  const primeiroNome = session.name.split(' ')[0];

  return (
    <div className="space-y-12">
      {/* Título de contexto */}
      <div>
        <h1 className="page-title">Olá, {primeiroNome}</h1>
        <p className="meta-text mt-1">
          Acompanhe suas escalas e participe dos ministérios.
        </p>
      </div>

      {/* Cartão principal: "Sua próxima escala" */}
      <section aria-labelledby="proxima-escala-heading">
        <h2 id="proxima-escala-heading" className="sr-only">Sua próxima escala</h2>

        {nextAssignment ? (
          <div className="card p-6 sm:p-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-3">
                <span className="badge-soft">Próxima escala</span>
                <p className="text-2xl sm:text-3xl font-semibold text-ink leading-snug">
                  Você serve em{' '}
                  <span>{nextAssignment.slot.department.name}</span> como{' '}
                  <span>{nextAssignment.slot.function?.name || nextAssignment.slot.title}</span>.
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 meta-text">
                  <span className="font-medium text-ink">
                    {new Date(nextAssignment.slot.startsAt).toLocaleDateString('pt-BR', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span className="tabular-nums">
                    {new Date(nextAssignment.slot.startsAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Sao_Paulo',
                    })}{' '}
                    às{' '}
                    {new Date(nextAssignment.slot.endsAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                </div>
              </div>

              {/* Ações do voluntário: confirmar em 1 clique; desmarcar pede confirmação no próprio cartão */}
              <AssignmentCardActions
                key={nextAssignment.id}
                assignmentId={nextAssignment.id}
                status={nextAssignment.status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING'}
                startsAt={nextAssignment.slot.startsAt.toISOString()}
                confirmAction={confirmAssignmentWithResult}
                declineAction={declineAssignmentWithResult}
              />
            </div>
          </div>
        ) : (
          <div className="card p-8 text-center">
            <div className="w-12 h-12 bg-surface-strong text-ink-muted rounded-full flex items-center justify-center mx-auto mb-3">
              <CalendarBlank size={24} className="text-ink-muted" />
            </div>
            <h3 className="text-lg font-semibold text-ink">Nenhuma escala nos próximos dias</h3>
            <p className="meta-text mt-1 max-w-md mx-auto">
              Você não está escalado(a) nos próximos dias. Quando for, aparecerá aqui.
            </p>
          </div>
        )}
      </section>

      <p className="meta-text -mt-6">
        Vai se ausentar em alguma data?{' '}
        <Link href="/minha-escala?aba=disponibilidade" className="font-medium text-ink underline underline-offset-2">
          Informe sua indisponibilidade
        </Link>
      </p>

      {/* Outras escalas futuras */}
      {upcomingAssignments.length > 0 && (
        <section>
          <h2 className="section-title mb-4">Outras escalas agendadas</h2>
          <div className="card divide-y divide-line overflow-hidden">
            {upcomingAssignments.map((asg) => (
              <div key={asg.id} className="min-h-[56px] p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="font-medium text-ink text-base block">
                    {asg.slot.program.title} — {asg.slot.function?.name || asg.slot.title}
                  </span>
                  <span className="meta-text">
                    {asg.slot.department.name} •{' '}
                    {new Date(asg.slot.startsAt).toLocaleDateString('pt-BR', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'America/Sao_Paulo',
                    })}{' '}
                    às{' '}
                    {new Date(asg.slot.startsAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                </div>

                <AssignmentCardActions
                  key={asg.id}
                  assignmentId={asg.id}
                  status={asg.status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING'}
                  startsAt={asg.slot.startsAt.toISOString()}
                  confirmAction={confirmAssignmentWithResult}
                  declineAction={declineAssignmentWithResult}
                  compact
                  canDecline={false}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Painel de Gestão (para Gestor, Ancião, Pastor e Administrador) */}
      {canViewManagement && (
        <section>
          <h2 className="section-title mb-4">Painel de Gestão</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Link
              href="/escalas?aba=vagas"
              className={`card card-hover block p-5 ${openSlotsCount > 0 ? 'bg-warning-soft' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="meta-text">Vagas Abertas</span>
                {openSlotsCount > 0 && <Warning size={18} className="text-warning-ink" />}
              </div>
              <span className={`mt-1 block text-3xl font-semibold tabular-nums ${openSlotsCount > 0 ? 'text-warning-ink' : 'text-ink'}`}>
                {openSlotsCount}
              </span>
              <span className="meta-text mt-2 block">Ver vagas e sugestões →</span>
            </Link>

            <Link
              href="/aprovacoes?aba=trocas"
              className={`card card-hover block p-5 ${pendingSwapsCount > 0 ? 'bg-warning-soft' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="meta-text">Trocas Pendentes</span>
                {pendingSwapsCount > 0 && <ArrowsLeftRight size={18} className="text-warning-ink" />}
              </div>
              <span className={`mt-1 block text-3xl font-semibold tabular-nums ${pendingSwapsCount > 0 ? 'text-warning-ink' : 'text-ink'}`}>
                {pendingSwapsCount}
              </span>
              <span className="meta-text mt-2 block">Revisar pedidos de troca →</span>
            </Link>

            <Link href={ESCALAS_ABA_MONTAGEM_URL} className="card card-hover block p-5">
              <span className="meta-text block">Programas e Cultos</span>
              <span className="mt-1 block text-3xl font-semibold tabular-nums text-ink">
                {upcomingProgramsCount}
              </span>
              <span className="meta-text mt-2 block">Montar escalas →</span>
            </Link>

            <Link href="/membros" className="card card-hover block p-5">
              <span className="meta-text block">Voluntários Ativos</span>
              <span className="mt-1 block text-3xl font-semibold tabular-nums text-ink">
                {totalActiveMembers}
              </span>
              <span className="meta-text mt-2 block">Gerenciar equipe →</span>
            </Link>

            <Link href="/historico" className="card card-hover block p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="meta-text">Histórico & Relatórios</span>
                <ChartBar size={20} className="text-ink-muted" />
              </div>
              <span className="mt-1 block text-3xl font-semibold text-ink">Métricas</span>
              <span className="meta-text mt-2 block">Acessar métricas e CSV →</span>
            </Link>

            <Link href="/aprovacoes" className="card card-hover block p-5">
              <span className="meta-text block">Aprovações Pendentes</span>
              <span className="mt-1 block text-3xl font-semibold tabular-nums text-ink">
                {pendingApprovalsCount}
              </span>
              <span className="meta-text mt-2 block">Cadastros, escalas e trocas →</span>
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

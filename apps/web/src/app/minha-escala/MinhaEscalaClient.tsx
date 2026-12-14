'use client';

import React, { useState, useMemo, useOptimistic } from 'react';
import Link from 'next/link';
import { CalendarMonthView, CalendarEventItem } from '@/components/CalendarMonthView';
import { ListBullets, Calendar, Check, ArrowsLeftRight, X, Warning } from '@/components/Icons';
import { ActionSubmitButton } from '@/components/ActionSubmitButton';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { useDialogBehavior } from '@/components/useDialogBehavior';
import { buildDeclineReason, isUrgentDecline } from '@/lib/decline-reason';
import { buildMinhaEscalaUrl } from './abas';

type ActionResult = { ok: true } | { ok: false; error: string };

export interface VolunteerAssignmentItem {
  id: string;
  status: 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'SUBSTITUTED';
  declinedReason?: string | null;
  slot: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    department: {
      id: string;
      name: string;
    };
    function?: {
      id: string;
      name: string;
    } | null;
    program: {
      id: string;
      title: string;
    };
  };
}

interface MinhaEscalaClientProps {
  assignments: VolunteerAssignmentItem[];
  confirmAction: (formData: FormData) => Promise<ActionResult>;
  declineAction: (formData: FormData) => Promise<ActionResult>;
}

const DECLINE_MODAL = 'desmarcar';

export function MinhaEscalaClient({
  assignments,
  confirmAction,
  declineAction,
}: MinhaEscalaClientProps) {
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [declineTarget, setDeclineTarget] = useState<VolunteerAssignmentItem | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [isSubmittingDecline, setIsSubmittingDecline] = useState(false);
  // Feedback por contexto: erro de confirmar fica no cartão; erro de desmarcar fica dentro do modal.
  const fb = useScopedFeedback();
  const closeDeclineDialog = () => {
    fb.clearModal(DECLINE_MODAL);
    setDeclineTarget(null);
  };
  const declineDialogRef = useDialogBehavior(declineTarget !== null, () => {
    if (!isSubmittingDecline) closeDeclineDialog();
  });

  // Atualização otimista imediata de status na listagem e no calendário
  const [optimisticAssignments, applyOptimisticUpdate] = useOptimistic(
    assignments,
    (
      state: VolunteerAssignmentItem[],
      update: { id: string; status: VolunteerAssignmentItem['status']; declinedReason?: string }
    ) =>
      state.map((item) =>
        item.id === update.id
          ? {
              ...item,
              status: update.status,
              declinedReason: update.declinedReason ?? item.declinedReason,
            }
          : item
      )
  );

  // Departamentos distintos em que o voluntário está escalado
  const departments = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of optimisticAssignments) {
      map.set(a.slot.department.id, a.slot.department.name);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [optimisticAssignments]);

  // Eventos mapeados para o componente de calendário
  const calendarEvents = useMemo<CalendarEventItem[]>(() => {
    return optimisticAssignments.map((asg) => {
      const startsAt = new Date(asg.slot.startsAt);
      const endsAt = new Date(asg.slot.endsAt);
      const timeStr = `${startsAt.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      })} - ${endsAt.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      })}`;

      return {
        id: asg.id,
        title: `${asg.slot.department.name} (${asg.slot.function?.name || asg.slot.title})`,
        date: asg.slot.startsAt,
        time: timeStr,
        departmentName: asg.slot.department.name,
        departmentId: asg.slot.department.id,
        status: asg.status,
        subtitle: `Culto: ${asg.slot.program.title} • Função: ${asg.slot.function?.name || asg.slot.title}`,
        meta: asg,
      };
    });
  }, [optimisticAssignments]);

  return (
    <div className="space-y-4">
      {/* Barra de alternância de visão */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2" role="group" aria-label="Modos de visualização da escala">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            className={`btn btn-sm btn-pill ${viewMode === 'list' ? 'btn-primary' : 'btn-secondary'}`}
          >
            <ListBullets size={16} weight={viewMode === 'list' ? 'fill' : 'regular'} />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            aria-pressed={viewMode === 'calendar'}
            className={`btn btn-sm btn-pill ${viewMode === 'calendar' ? 'btn-primary' : 'btn-secondary'}`}
          >
            <Calendar size={16} weight={viewMode === 'calendar' ? 'fill' : 'regular'} />
            Meu Calendário
          </button>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <CalendarMonthView
          events={calendarEvents}
          departments={departments}
          selectedDepartmentId={selectedDeptId}
          onSelectDepartmentId={setSelectedDeptId}
          canAddEvent={false}
          emptyStateMessage="Você não possui nenhuma escala agendada para este dia."
        />
      ) : optimisticAssignments.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="meta-text">
            Você não está escalado(a) nos próximos dias. Quando for escalado(a), aparecerá aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {optimisticAssignments.map((asg) => {
            const isPast = new Date(asg.slot.endsAt) < new Date();
            const startsAt = new Date(asg.slot.startsAt);
            const endsAt = new Date(asg.slot.endsAt);

            return (
              <div
                key={asg.id}
                className="card flex flex-col justify-between gap-4 p-4 sm:p-5 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-ink sm:text-lg">
                      {asg.slot.program.title}
                    </span>
                    <span
                      className={`badge-soft ${
                        asg.status === 'CONFIRMED'
                          ? 'bg-success-soft text-success-ink'
                          : asg.status === 'DECLINED'
                          ? 'bg-danger-soft text-danger-ink'
                          : asg.status === 'SUBSTITUTED'
                          ? 'bg-info-soft text-ink'
                          : 'bg-warning-soft text-warning-ink'
                      }`}
                    >
                      {asg.status === 'CONFIRMED'
                        ? 'Confirmado'
                        : asg.status === 'DECLINED'
                        ? 'Desmarcado'
                        : asg.status === 'SUBSTITUTED'
                        ? 'Substituído'
                        : 'Pendente'}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-ink">
                    {asg.slot.department.name} — {asg.slot.function?.name || asg.slot.title}
                  </p>

                  <p className="text-lg font-semibold tabular-nums text-ink">
                    {startsAt.toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Sao_Paulo',
                    })}{' '}
                    às{' '}
                    {endsAt.toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </p>

                  <p className="meta-text">
                    {startsAt.toLocaleDateString('pt-BR', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </p>

                  {asg.declinedReason && (
                    <p className="mt-1 text-sm font-medium text-danger-ink">
                      Motivo da desmarcação: {asg.declinedReason}
                    </p>
                  )}
                </div>

                {!isPast && asg.status !== 'DECLINED' && asg.status !== 'SUBSTITUTED' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {asg.status === 'PENDING' && (
                      <form
                        action={async (formData) => {
                          applyOptimisticUpdate({ id: asg.id, status: 'CONFIRMED' });
                          // Se falhar, a atualização otimista é desfeita e o erro aparece neste cartão.
                          await fb.run(
                            scopes.item(asg.id),
                            async () => {
                              const result = await confirmAction(formData);
                              return result.ok ? { ok: true } : { ok: false, error: result.error };
                            },
                            { retryable: true, fallbackError: 'Não foi possível confirmar sua presença.' },
                          );
                        }}
                      >
                        <input type="hidden" name="assignmentId" value={asg.id} />
                        <ActionSubmitButton
                          pendingText="Confirmando..."
                          className="btn btn-primary btn-sm"
                        >
                          <Check size={16} weight="bold" /> Confirmar presença
                        </ActionSubmitButton>
                      </form>
                    )}

                    <Link
                      href={buildMinhaEscalaUrl('trocas', { escala: asg.id })}
                      className="btn btn-secondary btn-sm"
                    >
                      <ArrowsLeftRight size={16} /> Pedir Troca
                    </Link>

                    <button
                      type="button"
                      onClick={() => {
                        fb.clearModal(DECLINE_MODAL);
                        setDeclineTarget(asg);
                        setDeclineReason('');
                      }}
                      className="btn btn-secondary btn-sm"
                    >
                      <X size={16} /> Desmarcar
                    </button>
                  </div>
                )}
                <ScopedFeedback feedback={fb} scope={scopes.item(asg.id)} className="w-full md:max-w-sm" />
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Desmarcação com Verificação de Urgência (<24h) */}
      {declineTarget && (() => {
        const isUrgent = isUrgentDecline(declineTarget.slot.startsAt);
        const modalScope = scopes.modal(DECLINE_MODAL);

        const closeDeclineModal = closeDeclineDialog;

        const handleConfirmDecline = async (e: React.FormEvent) => {
          e.preventDefault();
          setIsSubmittingDecline(true);
          try {
            const formData = new FormData();
            formData.set('assignmentId', declineTarget.id);
            formData.set('reason', buildDeclineReason(declineReason, declineTarget.slot.startsAt));
            const ok = await fb.run(
              modalScope,
              async () => {
                const result = await declineAction(formData);
                return result.ok ? { ok: true } : { ok: false, error: result.error };
              },
              { fallbackError: 'Não foi possível desmarcar da escala.' },
            );
            if (ok) {
              setDeclineTarget(null);
              setDeclineReason('');
            }
          } finally {
            setIsSubmittingDecline(false);
          }
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            ref={declineDialogRef}
            aria-label="Desmarcar da Escala"
            className="scrim"
          >
            <div className="menu-panel w-full max-w-md space-y-4 p-6">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <h3 className="section-title text-lg">
                  Desmarcar da Escala
                </h3>
                <button
                  type="button"
                  onClick={closeDeclineModal}
                  aria-label="Fechar"
                  className="btn-icon"
                >
                  <X size={20} />
                </button>
              </div>

              <div>
                <p className="text-sm text-ink">
                  Você está solicitando desmarcação em{' '}
                  <strong className="font-medium">{declineTarget.slot.department.name}</strong>{' '}
                  ({declineTarget.slot.function?.name || declineTarget.slot.title}).
                </p>
                <p className="meta-text mt-1">
                  Culto: <strong className="font-medium">{declineTarget.slot.program.title}</strong> •{' '}
                  {new Date(declineTarget.slot.startsAt).toLocaleDateString('pt-BR', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    timeZone: 'America/Sao_Paulo',
                  })}{' '}
                  às{' '}
                  {new Date(declineTarget.slot.startsAt).toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'America/Sao_Paulo',
                  })}
                </p>
              </div>

              {/* Alerta de Urgência (<24h) */}
              {isUrgent && (
                <div className="flex items-start gap-3 rounded-surface bg-warning-soft p-4 text-warning-ink">
                  <Warning size={20} className="shrink-0 mt-0.5 text-warning-ink" />
                  <div className="space-y-1 text-sm">
                    <p className="font-medium">Atenção: Este culto acontece em menos de 24 horas.</p>
                    <p>
                      A liderança será acionada imediatamente para buscar um substituto.
                      Se possível, entre em contato direto pelo WhatsApp com o gestor da sua equipe.
                    </p>
                  </div>
                </div>
              )}

              <form onSubmit={handleConfirmDecline} className="space-y-4">
                <ScopedFeedback feedback={fb} scope={modalScope} />
                <div>
                  <label htmlFor="decline-reason" className="field-label">
                    Motivo da ausência:
                  </label>
                  <textarea
                    id="decline-reason"
                    rows={3}
                    required
                    value={declineReason}
                    onChange={(e) => setDeclineReason(e.target.value)}
                    placeholder="Ex: Viagem inadiável, motivo de saúde familiar..."
                    className="input"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeDeclineModal}
                    disabled={isSubmittingDecline}
                    className="btn btn-secondary btn-sm"
                  >
                    Voltar
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmittingDecline || !declineReason.trim()}
                    className="btn btn-danger btn-sm"
                  >
                    {isSubmittingDecline ? 'Desmarcando...' : 'Confirmar desmarcação'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

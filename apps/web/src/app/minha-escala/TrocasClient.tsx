'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Modal } from '@/components/Modal';
import { ScrollTabs } from '@/components/ScrollTabs';
import { InlineConfirm } from '@/components/InlineConfirm';
import { friendlyApiError } from '@/lib/api-error';
import {
  ScopedFeedback,
  scopes,
  useClearFeedbackOnChange,
  useScopedFeedback,
} from '@/components/feedback';

interface PotentialTarget {
  id: string;
  name: string;
  photoUrl: string | null;
  memberships: {
    departmentId: string;
    functions: { functionId: string }[];
  }[];
}

interface MyAssignment {
  id: string;
  programTitle: string;
  departmentId: string;
  departmentName: string;
  functionId?: string | null;
  functionName: string;
  startsAt: string;
  endsAt: string;
}

export interface SwapItem {
  id: string;
  assignmentId: string;
  requesterId: string;
  targetUserId?: string | null;
  targetAssignmentId?: string | null;
  status: 'PENDING_TARGET' | 'PENDING_MANAGER' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reason?: string | null;
  managerNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  requester?: { id: string; name: string; photoUrl: string | null };
  targetUser?: { id: string; name: string; photoUrl: string | null } | null;
  reviewedBy?: { id: string; name: string } | null;
  assignment: {
    slot: {
      program: { title: string };
      department: { name: string };
      function?: { name: string } | null;
      title: string;
      startsAt: string;
      endsAt: string;
    };
  };
}

export type TrocasTab = 'recebidas' | 'solicitadas';

interface TrocasClientProps {
  userId: string;
  /** Sub-aba inicial (`?sub=`). Padrão: Recebidas. */
  initialTab?: TrocasTab;
  /**
   * Escala já validada no servidor (`?escala=ID`, do próprio usuário e futura): abre o pedido de
   * troca com ela selecionada. O backend continua validando o dono em `/api/trocas/solicitar`.
   */
  initialAssignmentId?: string | null;
  myFutureAssignments: MyAssignment[];
  potentialTargets: PotentialTarget[];
  initialSwaps?: {
    solicitadas: SwapItem[];
    recebidas: SwapItem[];
  };
}

export default function TrocasClient({
  userId: _userId,
  initialTab = 'recebidas',
  initialAssignmentId = null,
  myFutureAssignments,
  potentialTargets,
  initialSwaps,
}: TrocasClientProps) {
  const [activeTab, setActiveTab] = useState<TrocasTab>(initialTab);
  const [loading, setLoading] = useState(!initialSwaps);
  const [submitting, setSubmitting] = useState(false);
  const fb = useScopedFeedback();

  const [solicitadas, setSolicitadas] = useState<SwapItem[]>(initialSwaps?.solicitadas || []);
  const [recebidas, setRecebidas] = useState<SwapItem[]>(initialSwaps?.recebidas || []);

  // Modal de novo pedido de troca
  const [showModal, setShowModal] = useState(initialAssignmentId !== null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    initialAssignmentId ?? myFutureAssignments[0]?.id ?? '',
  );
  const [selectedTargetUserId, setSelectedTargetUserId] = useState('');
  const [swapReason, setSwapReason] = useState('');

  const MODAL_PEDIR = 'pedir-troca';
  const tabScope = (tab: TrocasTab) => scopes.tab(tab);

  // Ao trocar de aba, a mensagem de uma aba não vaza para a outra.
  useClearFeedbackOnChange(fb, activeTab);

  // `?sub=` muda com o componente já montado (navegação interna): a sub-aba acompanha a URL.
  const lastInitialTab = useRef(initialTab);
  useEffect(() => {
    if (lastInitialTab.current === initialTab) return;
    lastInitialTab.current = initialTab;
    setActiveTab(initialTab);
  }, [initialTab]);

  // Ações otimistas em andamento e a ordem das consultas: uma lista que chega do servidor
  // não pode apagar a remoção/cancelamento otimista de outra ação, nem uma resposta antiga
  // pode sobrescrever uma mais nova.
  const mutating = useRef(0);
  const loadSeq = useRef(0);

  // Carrega lista de trocas sob demanda (ou apenas se não vier do SSR)
  async function loadSwaps(showSpinner = false) {
    if (showSpinner) setLoading(true);
    const seq = ++loadSeq.current;
    try {
      const res = await fetch('/api/trocas');
      const data = await res.json().catch(() => null);
      if (seq !== loadSeq.current) return; // chegou uma consulta mais nova
      if (data?.success) {
        // Com ação otimista em andamento, a lista local é a verdade; a ação refaz a consulta ao terminar.
        if (mutating.current === 0) {
          setSolicitadas(data.data.solicitadas || []);
          setRecebidas(data.data.recebidas || []);
        }
      } else {
        fb.error(scopes.page, friendlyApiError(res.status, data?.error, 'Não foi possível carregar as trocas.'));
      }
    } catch {
      fb.error(scopes.page, 'Erro de conexão ao carregar trocas. Verifique sua internet e tente de novo.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialSwaps) {
      void loadSwaps(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSwaps]);

  // Estável: o Modal reexecuta o efeito de foco quando `onClose` muda de identidade.
  const closeModal = useCallback(() => {
    setShowModal(false);
    fb.clearModal('pedir-troca');
  }, [fb]);

  // Solicitar nova troca
  async function handleCreateSwap(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAssignmentId) return;

    setSubmitting(true);
    const modalScope = scopes.modal(MODAL_PEDIR);
    const ok = await fb.run(
      modalScope,
      async () => {
        const res = await fetch('/api/trocas/solicitar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assignmentId: selectedAssignmentId,
            targetUserId: selectedTargetUserId || undefined,
            reason: swapReason || undefined,
          }),
        });
        const data = await res.json().catch(() => null);
        return data?.success
          ? { ok: true, message: 'Solicitação de troca enviada com sucesso.' }
          : { ok: false, error: friendlyApiError(res.status, data?.error, 'Falha ao solicitar troca') };
      },
      {
        successScope: scopes.page,
        fallbackError: 'Falha ao solicitar troca',
        networkError: 'Erro de conexão ao solicitar troca. Verifique sua internet e tente de novo.',
      },
    );
    setSubmitting(false);
    if (ok) {
      closeModal();
      setSwapReason('');
      void loadSwaps(false);
    }
  }

  // Responder a um pedido (Aceitar ou Recusar) com atualização otimista.
  // Na falha, devolve SÓ este pedido à lista (nunca um retrato antigo da lista inteira, que apagaria
  // o que outra ação ou a consulta ao servidor tenha mudado nesse meio-tempo).
  function handleRespond(swap: SwapItem, action: 'ACCEPT' | 'REJECT') {
    const nome = swap.requester?.name ?? 'colega';
    const originalIndex = recebidas.findIndex((item) => item.id === swap.id);
    const restore = () =>
      setRecebidas((prev) => {
        if (prev.some((item) => item.id === swap.id)) return prev;
        const next = [...prev];
        next.splice(originalIndex < 0 ? 0 : Math.min(originalIndex, next.length), 0, swap);
        return next;
      });
    return fb.run(
      scopes.item(`recebida-${swap.id}`),
      async () => {
        mutating.current += 1;
        setRecebidas((prev) => prev.filter((item) => item.id !== swap.id));
        let succeeded = false;
        try {
          const res = await fetch('/api/trocas/responder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ swapRequestId: swap.id, action }),
          });
          const data = await res.json().catch(() => null);
          if (!data?.success) {
            restore();
            return { ok: false, error: friendlyApiError(res.status, data?.error, 'Erro ao processar resposta') };
          }
          succeeded = true;
          return {
            ok: true,
            message:
              action === 'ACCEPT'
                ? `Troca de ${nome} aceita. O pedido foi encaminhado para aprovação do gestor.`
                : `Proposta de troca de ${nome} recusada.`,
          };
        } catch (err) {
          restore();
          throw err;
        } finally {
          mutating.current -= 1;
          if (succeeded) void loadSwaps(false);
        }
      },
      {
        successScope: tabScope('recebidas'),
        retryable: true,
        fallbackError: 'Erro ao processar resposta',
        networkError: 'Erro de conexão ao responder pedido. Verifique sua internet e tente de novo.',
      },
    );
  }

  // Cancelar pedido com atualização otimista (a falha restaura só o status deste pedido).
  function handleCancel(swap: SwapItem) {
    const previousStatus = swap.status;
    const restore = () =>
      setSolicitadas((prev) =>
        prev.map((item) => (item.id === swap.id ? { ...item, status: previousStatus } : item)),
      );
    return fb.run(
      scopes.item(`solicitada-${swap.id}`),
      async () => {
        mutating.current += 1;
        setSolicitadas((prev) =>
          prev.map((item) => (item.id === swap.id ? { ...item, status: 'CANCELLED' } : item)),
        );
        let succeeded = false;
        try {
          const res = await fetch('/api/trocas/cancelar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ swapRequestId: swap.id }),
          });
          const data = await res.json().catch(() => null);
          if (!data?.success) {
            restore();
            return { ok: false, error: friendlyApiError(res.status, data?.error, 'Erro ao cancelar pedido') };
          }
          succeeded = true;
          return { ok: true, message: 'Pedido de troca cancelado.' };
        } catch (err) {
          restore();
          throw err;
        } finally {
          mutating.current -= 1;
          if (succeeded) void loadSwaps(false);
        }
      },
      {
        successScope: tabScope('solicitadas'),
        retryable: true,
        fallbackError: 'Erro ao cancelar pedido',
        networkError: 'Erro de conexão ao cancelar. Verifique sua internet e tente de novo.',
      },
    );
  }

  // Filtra voluntários compatíveis com o slot selecionado (memoizado)
  const eligibleTargets = useMemo(() => {
    const currentSelectedAssignment = myFutureAssignments.find(
      (a) => a.id === selectedAssignmentId
    );
    if (!currentSelectedAssignment) return potentialTargets;
    return potentialTargets.filter((pt) => {
      const mem = pt.memberships.find(
        (m) => m.departmentId === currentSelectedAssignment.departmentId
      );
      if (!mem) return false;
      if (currentSelectedAssignment.functionId) {
        return mem.functions.some((f) => f.functionId === currentSelectedAssignment.functionId);
      }
      return true;
    });
  }, [myFutureAssignments, potentialTargets, selectedAssignmentId]);

  return (
    <div className="space-y-6">
      {/* Descrição e ação principal (o título da página é "Minha Escala") */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <p className="meta-text">
          Proponha trocas de dias com colegas de ministério com aprovação do gestor.
        </p>

        {myFutureAssignments.length > 0 && (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="btn btn-primary btn-sm self-start sm:self-auto"
          >
            + Pedir Troca de Escala
          </button>
        )}
      </div>

      <ScopedFeedback feedback={fb} scope={scopes.page} />

      {/* Abas */}
      <ScrollTabs ariaLabel="Trocas de escala">
        <button
          type="button"
          onClick={() => setActiveTab('recebidas')}
          role="tab"
          id="aba-trocas-recebidas"
          aria-selected={activeTab === 'recebidas'}
          aria-controls="painel-trocas-recebidas"
          className="tab whitespace-nowrap"
        >
          Pedidos Recebidos
          {recebidas.length > 0 && (
            <span className="badge-count">
              {recebidas.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('solicitadas')}
          role="tab"
          id="aba-trocas-solicitadas"
          aria-selected={activeTab === 'solicitadas'}
          aria-controls="painel-trocas-solicitadas"
          className="tab whitespace-nowrap"
        >
          Minhas Solicitações
          {solicitadas.length > 0 && (
            <span className="badge-soft">
              {solicitadas.length}
            </span>
          )}
        </button>
      </ScrollTabs>

      {loading ? (
        <div className="meta-text py-12 text-center">Carregando trocas...</div>
      ) : (
        <div className="space-y-4">
          {/* Aba: Pedidos Recebidos */}
          {activeTab === 'recebidas' && (
            <div id="painel-trocas-recebidas" role="tabpanel" aria-labelledby="aba-trocas-recebidas" className="space-y-4">
              <ScopedFeedback feedback={fb} scope={tabScope('recebidas')} />
              {recebidas.length === 0 ? (
                <div className="card meta-text p-8 text-center">
                  Você não possui pedidos de troca pendentes para resposta.
                </div>
              ) : (
                recebidas.map((item) => {
                  const startsAt = new Date(item.assignment.slot.startsAt);
                  return (
                    <div
                      key={item.id}
                      className="card space-y-3 p-5"
                    >
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div>
                          <h3 className="text-lg font-semibold text-ink">
                            {item.assignment.slot.program.title}
                          </h3>
                          <p className="meta-text">
                            {item.assignment.slot.department.name} • {item.assignment.slot.function?.name || item.assignment.slot.title}
                          </p>
                        </div>

                        <div className="meta-text tabular-nums sm:text-right">
                          {startsAt.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'America/Sao_Paulo' })} •{' '}
                          {startsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                        </div>
                      </div>

                      <div className="panel-soft flex flex-col items-start justify-between gap-3 p-4 text-sm sm:flex-row sm:items-center">
                        <div>
                          <p className="text-ink">
                            <strong className="font-medium">{item.requester?.name}</strong> gostaria de passar esta escala para você.
                          </p>
                          {item.reason && (
                            <p className="meta-text mt-1">
                              Motivo: &quot;{item.reason}&quot;
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center">
                          <button
                            disabled={submitting}
                            onClick={() => handleRespond(item, 'ACCEPT')}
                            className="btn btn-primary btn-sm"
                          >
                            Aceitar Troca
                          </button>
                          <button
                            disabled={submitting}
                            onClick={() => handleRespond(item, 'REJECT')}
                            className="btn btn-secondary btn-sm"
                          >
                            Não Posso
                          </button>
                        </div>
                      </div>

                      <ScopedFeedback feedback={fb} scope={scopes.item(`recebida-${item.id}`)} />
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Aba: Minhas Solicitações */}
          {activeTab === 'solicitadas' && (
            <div id="painel-trocas-solicitadas" role="tabpanel" aria-labelledby="aba-trocas-solicitadas" className="space-y-4">
              <ScopedFeedback feedback={fb} scope={tabScope('solicitadas')} />
              {solicitadas.length === 0 ? (
                <div className="card meta-text p-8 text-center">
                  Você ainda não solicitou nenhuma troca de escala.
                </div>
              ) : (
                solicitadas.map((item) => {
                  const startsAt = new Date(item.assignment.slot.startsAt);
                  const statusMap: Record<string, { label: string; badge: string }> = {
                    PENDING_TARGET: { label: 'Aguardando colega', badge: 'bg-info-soft text-ink' },
                    PENDING_MANAGER: { label: 'Aguardando gestor', badge: 'bg-warning-soft text-warning-ink' },
                    APPROVED: { label: 'Aprovada', badge: 'bg-success-soft text-success-ink' },
                    REJECTED: { label: 'Recusada', badge: 'bg-danger-soft text-danger-ink' },
                    CANCELLED: { label: 'Cancelada', badge: 'bg-surface-strong text-ink-muted' },
                  };
                  const currentStatus = statusMap[item.status] || { label: item.status, badge: 'bg-surface-strong text-ink' };

                  return (
                    <div
                      key={item.id}
                      className="card space-y-3 p-5"
                    >
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`badge-soft ${currentStatus.badge}`}>
                              {currentStatus.label}
                            </span>
                            <span className="meta-text">
                              Proposto para: {item.targetUser?.name || 'Equipe aberta'}
                            </span>
                          </div>
                          <h3 className="mt-1 text-lg font-semibold text-ink">
                            {item.assignment.slot.program.title}
                          </h3>
                          <p className="meta-text">
                            {item.assignment.slot.department.name} • {item.assignment.slot.function?.name || item.assignment.slot.title}
                          </p>
                        </div>

                        <div className="meta-text tabular-nums sm:text-right">
                          {startsAt.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'America/Sao_Paulo' })} •{' '}
                          {startsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                        </div>
                      </div>

                      {item.reason && (
                        <p className="panel-soft meta-text p-3">
                          Motivo: {item.reason}
                        </p>
                      )}

                      {item.managerNotes && (
                        <p className="rounded-surface bg-warning-soft p-3 text-sm font-medium text-warning-ink">
                          Observação do gestor: {item.managerNotes}
                        </p>
                      )}

                      {(item.status === 'PENDING_TARGET' || item.status === 'PENDING_MANAGER') && (
                        <div className="flex justify-end pt-2">
                          <InlineConfirm
                            triggerLabel="Cancelar Pedido"
                            question="Cancelar esta solicitação de troca?"
                            confirmLabel="Confirmar cancelamento"
                            disabled={submitting}
                            triggerClassName="btn btn-ghost btn-sm text-danger-ink"
                            onConfirm={() => void handleCancel(item)}
                          />
                        </div>
                      )}

                      <ScopedFeedback feedback={fb} scope={scopes.item(`solicitada-${item.id}`)} />
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Solicitar Troca */}
      <Modal
        isOpen={showModal}
        onClose={closeModal}
        title="Pedir Troca de Escala"
      >
        <form onSubmit={handleCreateSwap} className="space-y-4">
          <ScopedFeedback feedback={fb} scope={scopes.modal(MODAL_PEDIR)} />
          <div>
            <label htmlFor="swap-assignment" className="field-label">
              Selecione sua Escala
            </label>
            <select
              id="swap-assignment"
              value={selectedAssignmentId}
              onChange={(e) => setSelectedAssignmentId(e.target.value)}
              className="input"
            >
              {myFutureAssignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.programTitle} — {a.departmentName} ({new Date(a.startsAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="swap-target" className="field-label">
              Substituto Indicado
            </label>
            <select
              id="swap-target"
              value={selectedTargetUserId}
              onChange={(e) => setSelectedTargetUserId(e.target.value)}
              className="input"
            >
              <option value="">Abrir para qualquer voluntário da equipe</option>
              {eligibleTargets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="meta-text mt-1">
              Apenas voluntários com a mesma função no departamento são listados.
            </p>
          </div>

          <div>
            <label htmlFor="swap-reason" className="field-label">
              Motivo da Troca (Opcional)
            </label>
            <textarea
              id="swap-reason"
              value={swapReason}
              onChange={(e) => setSwapReason(e.target.value)}
              maxLength={300}
              rows={3}
              placeholder="Ex.: Viagem de trabalho no fim de semana..."
              className="input"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={closeModal}
              className="btn btn-secondary btn-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary btn-sm"
            >
              {submitting ? 'Enviando...' : 'Enviar Solicitação'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { AlertBanner } from '@/components/AlertBanner';
import { Modal, ConfirmDialog } from '@/components/Modal';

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

interface TrocasClientProps {
  userId: string;
  isAdmin: boolean;
  isManager: boolean;
  myFutureAssignments: MyAssignment[];
  potentialTargets: PotentialTarget[];
  initialSwaps?: {
    solicitadas: SwapItem[];
    recebidas: SwapItem[];
    paraAprovacao: SwapItem[];
  };
}

export default function TrocasClient({
  userId: _userId,
  isAdmin,
  isManager,
  myFutureAssignments,
  potentialTargets,
  initialSwaps,
}: TrocasClientProps) {
  const [activeTab, setActiveTab] = useState<'recebidas' | 'solicitadas' | 'aprovacoes'>(
    isManager || isAdmin ? 'aprovacoes' : 'recebidas'
  );
  const [loading, setLoading] = useState(!initialSwaps);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [solicitadas, setSolicitadas] = useState<SwapItem[]>(initialSwaps?.solicitadas || []);
  const [recebidas, setRecebidas] = useState<SwapItem[]>(initialSwaps?.recebidas || []);
  const [paraAprovacao, setParaAprovacao] = useState<SwapItem[]>(initialSwaps?.paraAprovacao || []);

  // Modal de novo pedido de troca
  const [showModal, setShowModal] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(myFutureAssignments[0]?.id || '');
  const [selectedTargetUserId, setSelectedTargetUserId] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [cancelSwapId, setCancelSwapId] = useState<string | null>(null);
  const [rejectSwapId, setRejectSwapId] = useState<string | null>(null);

  // Carrega lista de trocas sob demanda (ou apenas se não vier do SSR)
  async function loadSwaps(showSpinner = false) {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch('/api/trocas');
      const data = await res.json();
      if (data.success) {
        setSolicitadas(data.data.solicitadas || []);
        setRecebidas(data.data.recebidas || []);
        setParaAprovacao(data.data.paraAprovacao || []);
      } else {
        setError(data.error || 'Erro ao carregar trocas');
      }
    } catch {
      setError('Erro de conexão ao carregar trocas');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialSwaps) {
      void loadSwaps(true);
    }
  }, [initialSwaps]);

  // Solicitar nova troca
  async function handleCreateSwap(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAssignmentId) return;

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/trocas/solicitar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: selectedAssignmentId,
          targetUserId: selectedTargetUserId || undefined,
          reason: swapReason || undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccess('Solicitação de troca enviada com sucesso.');
        setShowModal(false);
        setSwapReason('');
        void loadSwaps(false);
      } else {
        setError(data.error || 'Falha ao solicitar troca');
      }
    } catch {
      setError('Erro de conexão ao solicitar troca');
    } finally {
      setSubmitting(false);
    }
  }

  // Responder a um pedido (Aceitar ou Recusar) com atualização otimista
  async function handleRespond(swapRequestId: string, action: 'ACCEPT' | 'REJECT') {
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    // Atualização otimista imediata da lista
    const prevRecebidas = recebidas;
    setRecebidas((prev) => prev.filter((item) => item.id !== swapRequestId));

    try {
      const res = await fetch('/api/trocas/responder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swapRequestId, action }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccess(
          action === 'ACCEPT'
            ? 'Troca aceita. O pedido foi encaminhado para aprovação do gestor.'
            : 'Proposta de troca recusada.'
        );
        void loadSwaps(false);
      } else {
        setRecebidas(prevRecebidas);
        setError(data.error || 'Erro ao processar resposta');
      }
    } catch {
      setRecebidas(prevRecebidas);
      setError('Erro de conexão ao responder pedido');
    } finally {
      setSubmitting(false);
    }
  }

  // Cancelar pedido com atualização otimista
  async function handleCancel(swapRequestId: string) {
    setSubmitting(true);
    setError(null);

    const prevSolicitadas = solicitadas;
    setSolicitadas((prev) =>
      prev.map((item) => (item.id === swapRequestId ? { ...item, status: 'CANCELLED' } : item))
    );

    try {
      const res = await fetch('/api/trocas/cancelar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swapRequestId }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccess('Pedido de troca cancelado.');
        setCancelSwapId(null);
        void loadSwaps(false);
      } else {
        setSolicitadas(prevSolicitadas);
        setError(data.error || 'Erro ao cancelar pedido');
      }
    } catch {
      setSolicitadas(prevSolicitadas);
      setError('Erro de conexão ao cancelar');
    } finally {
      setSubmitting(false);
    }
  }

  // Aprovar ou Rejeitar pelo Gestor com atualização otimista
  async function handleReview(swapRequestId: string, action: 'APPROVE' | 'REJECT', notes?: string) {
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    const prevParaAprovacao = paraAprovacao;
    setParaAprovacao((prev) => prev.filter((item) => item.id !== swapRequestId));

    try {
      const res = await fetch('/api/trocas/aprovar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swapRequestId, action, notes }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccess(
          action === 'APPROVE'
            ? 'Troca aprovada com sucesso. A escala foi atualizada automaticamente.'
            : 'Troca rejeitada.'
        );
        void loadSwaps(false);
      } else {
        setParaAprovacao(prevParaAprovacao);
        setError(data.error || 'Erro ao revisar troca');
      }
    } catch {
      setParaAprovacao(prevParaAprovacao);
      setError('Erro de conexão ao revisar troca');
    } finally {
      setSubmitting(false);
    }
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
      {/* Cabeçalho */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="page-title">Trocas de Escala</h1>
          <p className="meta-text mt-1">
            Proponha trocas de dias com colegas de ministério com aprovação do gestor.
          </p>
        </div>

        {myFutureAssignments.length > 0 && (
          <button
            onClick={() => setShowModal(true)}
            className="btn btn-primary btn-sm self-start sm:self-auto"
          >
            + Pedir Troca de Escala
          </button>
        )}
      </div>

      {error && <AlertBanner type="erro" message={error} />}
      {success && <AlertBanner type="sucesso" message={success} />}

      {/* Abas */}
      <div role="tablist" aria-label="Seções de trocas" className="flex gap-4 overflow-x-auto border-b border-line">
        {(isManager || isAdmin) && (
          <button
            type="button"
            onClick={() => setActiveTab('aprovacoes')}
            role="tab"
            aria-selected={activeTab === 'aprovacoes'}
            className="tab whitespace-nowrap"
          >
            Aprovações Pendentes
            {paraAprovacao.length > 0 && (
              <span className="badge-count">
                {paraAprovacao.length}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('recebidas')}
          role="tab"
            aria-selected={activeTab === 'recebidas'}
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
            aria-selected={activeTab === 'solicitadas'}
            className="tab whitespace-nowrap"
        >
          Minhas Solicitações
          {solicitadas.length > 0 && (
            <span className="badge-soft">
              {solicitadas.length}
            </span>
          )}
        </button>
      </div>

      {loading ? (
        <div className="meta-text py-12 text-center">Carregando trocas...</div>
      ) : (
        <div className="space-y-4">
          {/* Aba: Aprovações do Gestor */}
          {activeTab === 'aprovacoes' && (
            <>
              {paraAprovacao.length === 0 ? (
                <div className="card meta-text p-8 text-center">
                  Nenhum pedido de troca aguardando sua aprovação no momento.
                </div>
              ) : (
                paraAprovacao.map((item) => {
                  const startsAt = new Date(item.assignment.slot.startsAt);
                  return (
                    <div
                      key={item.id}
                      className="card space-y-3 p-5"
                    >
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div>
                          <span className="badge-soft bg-warning-soft text-warning-ink">
                            Aguardando Aprovação do Gestor
                          </span>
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

                      <div className="panel-soft flex flex-col items-start justify-between gap-3 p-4 text-sm sm:flex-row sm:items-center">
                        <div>
                          <p className="text-ink">
                            <strong className="font-medium">Solicitante:</strong> {item.requester?.name}
                          </p>
                          <p className="text-ink">
                            <strong className="font-medium">Substituto voluntário:</strong> {item.targetUser?.name || 'Qualquer voluntário'}
                          </p>
                          {item.reason && (
                            <p className="meta-text mt-1">
                              Motivo informado: &quot;{item.reason}&quot;
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center">
                          <button
                            disabled={submitting}
                            onClick={() => handleReview(item.id, 'APPROVE')}
                            className="btn btn-primary btn-sm"
                          >
                            Aprovar Troca
                          </button>
                          <button
                            disabled={submitting}
                            onClick={() => setRejectSwapId(item.id)}
                            className="btn btn-secondary btn-sm"
                          >
                            Rejeitar
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* Aba: Pedidos Recebidos */}
          {activeTab === 'recebidas' && (
            <>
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
                            onClick={() => handleRespond(item.id, 'ACCEPT')}
                            className="btn btn-primary btn-sm"
                          >
                            Aceitar Troca
                          </button>
                          <button
                            disabled={submitting}
                            onClick={() => handleRespond(item.id, 'REJECT')}
                            className="btn btn-secondary btn-sm"
                          >
                            Não Posso
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* Aba: Minhas Solicitações */}
          {activeTab === 'solicitadas' && (
            <>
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
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => setCancelSwapId(item.id)}
                            className="btn btn-ghost btn-sm text-danger-ink"
                          >
                            Cancelar Pedido
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      )}

      {/* Modal: Solicitar Troca */}
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title="Pedir Troca de Escala"
      >
        <form onSubmit={handleCreateSwap} className="space-y-4">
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
              onClick={() => setShowModal(false)}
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

      <ConfirmDialog
        isOpen={Boolean(cancelSwapId)}
        onClose={() => setCancelSwapId(null)}
        onConfirm={() => {
          if (cancelSwapId) void handleCancel(cancelSwapId);
        }}
        title="Cancelar Pedido de Troca"
        description="Deseja realmente cancelar esta solicitação de troca?"
        confirmLabel="Cancelar Pedido"
        variant="danger"
        loading={submitting}
      />

      <ConfirmDialog
        isOpen={Boolean(rejectSwapId)}
        onClose={() => setRejectSwapId(null)}
        onConfirm={(notes) => {
          if (rejectSwapId) {
            const id = rejectSwapId;
            setRejectSwapId(null);
            void handleReview(id, 'REJECT', notes);
          }
        }}
        title="Rejeitar Troca de Escala"
        description="Informe opcionalmente o motivo da rejeição para o voluntário."
        confirmLabel="Rejeitar Troca"
        variant="danger"
        loading={submitting}
        withInput
        inputLabel="Motivo da rejeição (opcional)"
        inputPlaceholder="Ex.: Conflito de escala na equipe..."
      />
    </div>
  );
}

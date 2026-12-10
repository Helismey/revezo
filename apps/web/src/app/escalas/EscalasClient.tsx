'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertBanner } from '@/components/AlertBanner';
import {
  Sparkle,
  Lightbulb,
  Check,
  X,
  WhatsappLogo,
  Trash,
  Plus,
  Warning,
  Printer,
} from '@/components/Icons';
import { SchedulePrintModal } from '@/components/SchedulePrintModal';
import { ConfirmDialog } from '@/components/Modal';
import { isDateInUnavailablePeriods, matchesPreferredWeekdays } from '@revezo/domain';

export interface SerializedSlot {
  id: string;
  title: string;
  departmentId: string;
  departmentName: string;
  functionId?: string | null;
  functionName?: string | null;
  startsAt: string;
  endsAt: string;
  requiredCount: number;
  assignments: {
    id: string;
    userId: string;
    userName: string;
    status: string;
  }[];
}

export interface SerializedProgram {
  id: string;
  title: string;
  date: string;
  slots: SerializedSlot[];
}

export interface AvailableVolunteer {
  id: string;
  name: string;
  departmentIds: string[];
  functionIds: string[];
  availabilities?: {
    kind: 'PREFERRED_WEEKDAY' | 'UNAVAILABLE_PERIOD';
    weekday?: number | null;
    from?: string | null;
    to?: string | null;
  }[];
  isOverloaded?: boolean;
  consecutiveWeekendsCount?: number;
  assignmentsIn30Days?: number;
}

interface EscalasClientProps {
  programs: SerializedProgram[];
  volunteers: AvailableVolunteer[];
  isManagerOrAdmin: boolean;
  canManageAll?: boolean;
  managedDepartmentIds?: string[];
}

export function EscalasClient({
  programs,
  volunteers,
  isManagerOrAdmin,
  canManageAll = false,
  managedDepartmentIds = [],
}: EscalasClientProps) {
  const router = useRouter();
  const [selectedProgramId, setSelectedProgramId] = useState<string>(
    programs[0]?.id || ''
  );
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'sucesso' | 'erro'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedAssignmentId, setCopiedAssignmentId] = useState<string | null>(null);

  // Estados para a Geração Automática (Fase 4)
  const [showAutoModal, setShowAutoModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [autoPreview, setAutoPreview] = useState<{
    proposals: {
      slotId: string;
      slotTitle: string;
      startsAt: string;
      endsAt: string;
      candidate: { id: string; name: string };
      reason: string;
    }[];
    unfilledSlots: {
      slotId: string;
      slotTitle: string;
      missingCount: number;
      diagnosis: string;
    }[];
    totalFilled: number;
  } | null>(null);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState<string>('');
  const [selectedProposals, setSelectedProposals] = useState<Set<string>>(new Set());

  // Função para solicitar prévia de escala automática
  const handleOpenAutoSchedule = async () => {
    if (!currentProgram) return;
    setMessage(null);
    setIsGenerating(true);
    setShowAutoModal(true);

    try {
      const res = await fetch('/api/escalas/gerar-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ programId: currentProgram.id }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({
          type: 'erro',
          text: data.error || 'Erro ao gerar prévia da escala automática.',
        });
        setShowAutoModal(false);
        return;
      }

      setAutoPreview(data.data);
      // Seleciona todas as propostas por padrão
      const allProposalKeys = new Set<string>(
        data.data.proposals.map((p: any) => `${p.slotId}-${p.candidate.id}`)
      );
      setSelectedProposals(allProposalKeys);
    } catch {
      setMessage({
        type: 'erro',
        text: 'Falha de comunicação ao gerar prévia da escala.',
      });
      setShowAutoModal(false);
    } finally {
      setIsGenerating(false);
    }
  };

  // Função para aplicar as atribuições propostas
  const handleApplyAutoSchedule = async () => {
    if (!autoPreview || !currentProgram) return;
    setLoading(true);
    setMessage(null);

    const assignmentsToApply = autoPreview.proposals
      .filter((p) => selectedProposals.has(`${p.slotId}-${p.candidate.id}`))
      .map((p) => ({
        slotId: p.slotId,
        userId: p.candidate.id,
      }));

    if (assignmentsToApply.length === 0) {
      setMessage({
        type: 'erro',
        text: 'Nenhuma escala foi selecionada para aplicação.',
      });
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/escalas/aplicar-geracao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          programId: currentProgram.id,
          assignments: assignmentsToApply,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({
          type: 'erro',
          text: data.error || 'Erro ao aplicar geração de escalas.',
        });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: data.message || `${data.data.createdCount} escala(s) aplicada(s) com sucesso.`,
      });
      setShowAutoModal(false);
      router.refresh();
    } catch {
      setMessage({
        type: 'erro',
        text: 'Erro ao conectar com o servidor para aplicar escalas.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyConfirmationLink = async (assignmentId: string) => {
    try {
      const res = await fetch('/api/escalas/token-confirmacao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao gerar link de confirmação' });
        return;
      }
      await navigator.clipboard.writeText(data.whatsappMessage || data.confirmationUrl);
      setCopiedAssignmentId(assignmentId);
      setMessage({
        type: 'sucesso',
        text: 'Mensagem com link de confirmação copiada. Cole no WhatsApp do voluntário.',
      });
      setTimeout(() => setCopiedAssignmentId(null), 4000);
    } catch {
      setMessage({ type: 'erro', text: 'Não foi possível copiar o link de confirmação.' });
    }
  };

  const handleQuickApprove = async (assignmentId: string) => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch('/api/escalas/aprovar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentIds: [assignmentId] }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao aprovar escala');
      }
      setMessage({
        type: 'sucesso',
        text: 'Escala aprovada com sucesso. O voluntário já pode visualizar e confirmar a presença.',
      });
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao aprovar escala';
      setMessage({ type: 'erro', text: msg });
    } finally {
      setLoading(false);
    }
  };

  const currentProgram = programs.find((p) => p.id === selectedProgramId);

  const handleAssign = async (slotId: string) => {
    if (!selectedVolunteerId) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/escalas/atribuir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId,
          userId: selectedVolunteerId,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setMessage({
          type: 'erro',
          text: data.error || 'Não foi possível atribuir a escala.',
        });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: 'Voluntário escalado com sucesso.',
      });
      setActiveSlotId(null);
      setSelectedVolunteerId('');
      router.refresh();
    } catch {
      setMessage({
        type: 'erro',
        text: 'Erro de comunicação ao salvar escala.',
      });
    } finally {
      setLoading(false);
    }
  };

  const [pendingRemoveAssignmentId, setPendingRemoveAssignmentId] = useState<string | null>(null);

  const handleRemove = async (assignmentId: string) => {
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/escalas/remover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setMessage({
          type: 'erro',
          text: data.error || 'Erro ao remover voluntário da escala.',
        });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: 'Escala removida com sucesso.',
      });
      setPendingRemoveAssignmentId(null);
      router.refresh();
    } catch {
      setMessage({
        type: 'erro',
        text: 'Erro de comunicação ao remover escala.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Seleção do Programa e Ações do Gestor */}
      <div className="card flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
        <div>
          <label htmlFor="program-select" className="field-label">
            Selecione o Programa / Culto
          </label>
          <select
            id="program-select"
            value={selectedProgramId}
            onChange={(e) => {
              setSelectedProgramId(e.target.value);
              setMessage(null);
              setActiveSlotId(null);
              setAutoPreview(null);
            }}
            className="input w-auto"
          >
            {programs.map((prog) => (
              <option key={prog.id} value={prog.id}>
                {prog.title} —{' '}
                {new Date(prog.date).toLocaleDateString('pt-BR', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'America/Sao_Paulo',
                })}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-stretch sm:flex-nowrap sm:self-end">
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="btn btn-secondary btn-sm flex-1 sm:flex-none"
            title="Visualizar e Imprimir Escala para Mural (Folha A4)"
          >
            <Printer size={18} />
            <span>Imprimir Mural A4</span>
          </button>

          {isManagerOrAdmin && currentProgram && (
            <button
              type="button"
              onClick={handleOpenAutoSchedule}
              disabled={loading || isGenerating}
              className="btn btn-primary btn-sm flex-1 sm:flex-none"
            >
              <Sparkle size={18} weight="fill" />
              <span>{isGenerating ? 'Calculando escalas...' : 'Gerar Escala Automática'}</span>
            </button>
          )}
        </div>
      </div>

      {message && (
        <AlertBanner type={message.type} message={message.text} />
      )}

      {/* Grade de Slots do Programa Selecionado */}
      {currentProgram && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="section-title">
              Grade de Escalas: {currentProgram.title}
            </h2>
            <span className="meta-text">
              {currentProgram.slots.length} partes/funções no cronograma
            </span>
          </div>

          <div className="space-y-4">
            {currentProgram.slots.map((slot) => {
              const startsAt = new Date(slot.startsAt);
              const endsAt = new Date(slot.endsAt);
              const isSlotOpen = slot.assignments.length < slot.requiredCount;
              const canManageSlot = canManageAll || managedDepartmentIds.includes(slot.departmentId);

              // Voluntários compatíveis com o departamento do slot
              const candidateVolunteers = volunteers.filter((v) =>
                v.departmentIds.includes(slot.departmentId)
              );

              return (
                <div key={slot.id} className="card space-y-3 p-4 sm:p-5">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-ink">
                          {slot.title}
                        </span>
                        {slot.functionName && (
                          <span className="badge-soft">
                            {slot.functionName}
                          </span>
                        )}
                        {isSlotOpen ? (
                          <span className="badge-soft bg-warning-soft text-warning-ink">
                            Vaga aberta ({slot.assignments.length}/{slot.requiredCount})
                          </span>
                        ) : (
                          <span className="badge-soft bg-success-soft text-success-ink">
                            Completa ({slot.assignments.length}/{slot.requiredCount})
                          </span>
                        )}
                      </div>
                      <p className="text-lg font-semibold tabular-nums text-ink">
                        {startsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}{' '}
                        às {endsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                      </p>
                      <span className="meta-text">{slot.departmentName}</span>
                    </div>

                    {canManageSlot && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSlotId(activeSlotId === slot.id ? null : slot.id);
                          setSelectedVolunteerId('');
                          setMessage(null);
                        }}
                        className="btn btn-secondary btn-sm self-start sm:self-auto"
                      >
                        {activeSlotId === slot.id ? (
                          'Fechar'
                        ) : (
                          <>
                            <Plus size={14} weight="bold" /> Escalar voluntário
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Formulário inline para escalar voluntário */}
                  {activeSlotId === slot.id && canManageSlot && (
                    <div className="panel-soft mt-2 space-y-3 p-4">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <select
                          value={selectedVolunteerId}
                          onChange={(e) => setSelectedVolunteerId(e.target.value)}
                          className="input min-h-touch flex-1 py-2 text-sm"
                        >
                          <option value="">Selecione um voluntário...</option>
                          {candidateVolunteers.map((vol) => {
                            const unavailablePeriods =
                              vol.availabilities
                                ?.filter((a) => a.kind === 'UNAVAILABLE_PERIOD' && a.from && a.to)
                                .map((a) => ({ from: a.from!, to: a.to! })) || [];

                            const isUnavailable = isDateInUnavailablePeriods(
                              slot.startsAt,
                              slot.endsAt,
                              unavailablePeriods
                            );

                            const preferredDays =
                              vol.availabilities
                                ?.filter((a) => a.kind === 'PREFERRED_WEEKDAY' && typeof a.weekday === 'number')
                                .map((a) => a.weekday as number) || [];

                            const isOutsidePreferences = !matchesPreferredWeekdays(
                              slot.startsAt,
                              preferredDays
                            );

                            let tag = '';
                            if (isUnavailable) {
                              tag = ' [Indisponível no período]';
                            } else if (vol.isOverloaded) {
                              tag = ` [Sobrecarga: ${vol.consecutiveWeekendsCount ? `${vol.consecutiveWeekendsCount} fds seguidos` : 'recente'}]`;
                            } else if (isOutsidePreferences) {
                              tag = ' [Fora dos dias preferidos]';
                            }

                            return (
                              <option key={vol.id} value={vol.id} disabled={isUnavailable}>
                                {vol.name}
                                {tag}
                              </option>
                            );
                          })}
                        </select>

                        <button
                          type="button"
                          disabled={!selectedVolunteerId || loading}
                          onClick={() => handleAssign(slot.id)}
                          className="btn btn-primary btn-sm"
                        >
                          <Check size={14} weight="bold" />
                          {loading ? 'Salvando...' : 'Confirmar escala'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Lista de voluntários escalados neste slot */}
                  <div className="pt-1">
                    {slot.assignments.length === 0 ? (
                      <p className="meta-text">Nenhum voluntário escalado ainda.</p>
                    ) : (
                      <div className="space-y-2">
                        {slot.assignments.map((asg) => (
                          <div
                            key={asg.id}
                            className="panel-soft flex items-center justify-between gap-2 px-4 py-2 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${asg.status === 'PENDING_APPROVAL' ? 'bg-warning-ink' : 'bg-primary'}`} />
                              <span className="font-medium text-ink">{asg.userName}</span>
                              <span
                                className={`badge-soft ${
                                  asg.status === 'CONFIRMED'
                                    ? 'bg-success-soft text-success-ink'
                                    : asg.status === 'PENDING_APPROVAL'
                                    ? 'bg-warning-soft text-warning-ink'
                                    : 'bg-info-soft text-ink'
                                }`}
                              >
                                {asg.status === 'CONFIRMED'
                                  ? 'Confirmado'
                                  : asg.status === 'PENDING_APPROVAL'
                                  ? 'Aguardando Líder'
                                  : 'Pendente'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {asg.status === 'PENDING_APPROVAL' && canManageSlot && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickApprove(asg.id)}
                                  className="btn btn-primary btn-sm"
                                  title="Aprovar escala preliminar gerada pela liderança"
                                >
                                  <Check size={14} weight="bold" /> Aprovar
                                </button>
                              )}

                              {asg.status !== 'PENDING_APPROVAL' && canManageSlot && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyConfirmationLink(asg.id)}
                                  className="btn btn-ghost btn-sm gap-1.5 px-3"
                                  title="Copiar mensagem com link de confirmação para o WhatsApp"
                                >
                                  {copiedAssignmentId === asg.id ? (
                                    <>
                                      <Check size={14} weight="bold" />
                                      <span>Copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <WhatsappLogo size={14} />
                                      <span>Link WhatsApp</span>
                                    </>
                                  )}
                                </button>
                              )}

                              {canManageSlot && (
                                <button
                                  type="button"
                                  onClick={() => setPendingRemoveAssignmentId(asg.id)}
                                  aria-label="Remover"
                                  className="btn-icon bg-transparent"
                                  title="Remover da escala"
                                >
                                  <Trash size={15} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de Prévia e Aplicação de Geração Automática */}
      {showAutoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Prévia da Geração Automática"
          className="scrim"
        >
          <div className="menu-panel flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden">
            {/* Cabeçalho do Modal */}
            <div className="flex items-center justify-between border-b border-line p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Sparkle size={20} weight="fill" className="flex-shrink-0 text-ink" />
                <div>
                  <h3 className="section-title text-lg">
                    Prévia da Geração Automática
                  </h3>
                  <p className="meta-text">
                    {currentProgram?.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAutoModal(false)}
                className="btn-icon"
                aria-label="Fechar modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Conteúdo do Modal */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
              {isGenerating ? (
                <div className="py-12 text-center space-y-3">
                  <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  <p className="text-sm font-medium text-ink">
                    Calculando melhor distribuição e avaliando histórico...
                  </p>
                  <p className="meta-text">
                    Verificando disponibilidade, limites diários e ausência de conflitos.
                  </p>
                </div>
              ) : autoPreview ? (
                <>
                  {/* Resumo do cálculo */}
                  <div className="panel-soft flex items-center justify-between gap-3 p-4 text-sm">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                      <Lightbulb size={16} className="flex-shrink-0 text-ink" />
                      <span><strong className="tabular-nums">{autoPreview.totalFilled}</strong> sugestão(ões) de voluntários encontrada(s)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedProposals.size === autoPreview.proposals.length) {
                          setSelectedProposals(new Set());
                        } else {
                          setSelectedProposals(
                            new Set(autoPreview.proposals.map((p) => `${p.slotId}-${p.candidate.id}`))
                          );
                        }
                      }}
                      className="btn btn-ghost btn-sm"
                    >
                      {selectedProposals.size === autoPreview.proposals.length
                        ? 'Desmarcar todas'
                        : 'Selecionar todas'}
                    </button>
                  </div>

                  {/* Lista de Atribuições Sugeridas */}
                  {autoPreview.proposals.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm font-medium text-ink-muted">
                        Escalas Sugeridas para Atribuição
                      </h4>
                      <div className="card divide-y divide-line overflow-hidden">
                        {autoPreview.proposals.map((prop) => {
                          const key = `${prop.slotId}-${prop.candidate.id}`;
                          const isChecked = selectedProposals.has(key);
                          const startsAt = new Date(prop.startsAt);

                          return (
                            <label
                              key={key}
                              className={`flex cursor-pointer items-start gap-3 p-4 transition-colors ${
                                isChecked ? 'bg-surface-soft' : 'hover:bg-surface-soft'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  const next = new Set(selectedProposals);
                                  if (e.target.checked) next.add(key);
                                  else next.delete(key);
                                  setSelectedProposals(next);
                                }}
                                className="mt-1 h-4 w-4 accent-primary"
                              />
                              <div className="flex-1 space-y-0.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-sm font-medium text-ink">
                                    {prop.candidate.name}
                                  </span>
                                  <span className="meta-text tabular-nums">
                                    {startsAt.toLocaleTimeString('pt-BR', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      timeZone: 'America/Sao_Paulo',
                                    })}
                                  </span>
                                </div>
                                <p className="text-sm font-medium text-ink">
                                  {prop.slotTitle}
                                </p>
                                <p className="meta-text">
                                  Critério: {prop.reason}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="panel-soft meta-text p-4 text-center">
                      Nenhum slot necessita de atribuição ou não foram encontrados candidatos.
                    </div>
                  )}

                  {/* Vagas que permanecerão abertas */}
                  {autoPreview.unfilledSlots.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <h4 className="inline-flex items-center gap-1.5 text-sm font-medium text-warning-ink">
                        <Warning size={16} weight="fill" className="flex-shrink-0 text-warning-ink" />
                        <span>Vagas que Permanecerão Abertas (<span className="tabular-nums">{autoPreview.unfilledSlots.length}</span>)</span>
                      </h4>
                      <div className="space-y-2">
                        {autoPreview.unfilledSlots.map((unfilled) => (
                          <div
                            key={unfilled.slotId}
                            className="space-y-1 rounded-surface bg-warning-soft p-4 text-sm"
                          >
                            <div className="flex items-center justify-between gap-2 font-medium text-ink">
                              <span>{unfilled.slotTitle}</span>
                              <span className="text-warning-ink tabular-nums">
                                {unfilled.missingCount} vaga(s) sem candidato
                              </span>
                            </div>
                            <p className="meta-text">{unfilled.diagnosis}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Rodapé de Ações */}
            <div className="flex flex-col items-center justify-end gap-3 border-t border-line p-4 sm:flex-row sm:p-5">
              <button
                type="button"
                onClick={() => setShowAutoModal(false)}
                className="btn btn-secondary btn-sm w-full sm:w-auto"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleApplyAutoSchedule}
                disabled={loading || isGenerating || selectedProposals.size === 0}
                className="btn btn-primary btn-sm w-full sm:w-auto"
              >
                <Check size={16} weight="bold" />
                <span>
                  {loading
                    ? 'Aplicando...'
                    : `Aplicar ${selectedProposals.size} Escala(s) Selecionada(s)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Impressão de Mural A4 */}
      <SchedulePrintModal
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        programs={programs}
        currentProgramId={selectedProgramId}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingRemoveAssignmentId)}
        onClose={() => setPendingRemoveAssignmentId(null)}
        onConfirm={() => {
          if (pendingRemoveAssignmentId) {
            void handleRemove(pendingRemoveAssignmentId);
          }
        }}
        title="Remover Voluntário da Escala"
        description="Deseja realmente remover este voluntário desta função na escala?"
        confirmLabel="Remover"
        variant="danger"
        loading={loading}
      />
    </div>
  );
}

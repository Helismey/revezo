'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OpenSlotSuggestion } from '@revezo/db';
import { formatScheduleDateTimePtBr } from '@revezo/domain';
import { CheckCircle } from '@/components/Icons';
import { ScopedFeedback, scopes, useClearFeedbackOnChange, useScopedFeedback } from '@/components/feedback';

interface VagasAbertasClientProps {
  /**
   * Vagas e sugestões, carregadas no servidor só quando esta aba está ativa (`?aba=vagas`).
   * `null` = ainda não carregadas (a aba foi aberta e a página está buscando).
   */
  openSlots: OpenSlotSuggestion[] | null;
  /** `false` enquanto outra aba está à frente: o painel segue montado, mas oculto. */
  active?: boolean;
}

/** Escopo de feedback de uma vaga (erro e sucesso aparecem no próprio cartão da vaga). */
const vagaScope = (slotId: string) => scopes.item(`vaga-${slotId}`);

export function VagasAbertasClient({ openSlots, active = true }: VagasAbertasClientProps) {
  const router = useRouter();
  const fb = useScopedFeedback();
  const [slots, setSlots] = useState<OpenSlotSuggestion[]>(openSlots ?? []);
  const [selectedDept, setSelectedDept] = useState<string>('todos');
  const [loadingSlotId, setLoadingSlotId] = useState<string | null>(null);

  // Mantém o estado local consistente com o servidor: a cada nova lista (router.refresh, nova visita
  // à aba, atribuição feita na Montagem) a cópia local é substituída. Entre uma e outra, a atribuição
  // rápida atualiza a lista de forma otimista, sem perder filtro nem posição.
  useEffect(() => {
    if (openSlots) setSlots(openSlots);
  }, [openSlots]);

  // Trocar de aba limpa as mensagens desta aba.
  useClearFeedbackOnChange(fb, active);

  // Departamentos únicos para o filtro (da lista mais recente do servidor, para o filtro não encolher
  // quando uma vaga é preenchida).
  const departments = Array.from(
    new Map((openSlots ?? slots).map((s) => [s.departmentId, s.departmentName])).entries()
  ).map(([id, name]) => ({ id, name }));

  const filteredSlots =
    selectedDept === 'todos' ? slots : slots.filter((s) => s.departmentId === selectedDept);

  const handleQuickAssign = async (slot: OpenSlotSuggestion, userId: string, volunteerName: string) => {
    const slotId = slot.slotId;
    setLoadingSlotId(slotId);
    // A vaga some da lista quando fica completa (e sem desmarcação registrada): o sucesso então
    // aparece no topo da aba, porque o cartão deixa de existir.
    const willDisappear =
      slot.currentAssignmentsCount + 1 >= slot.requiredCount && slot.declinedAssignments.length === 0;

    try {
      const ok = await fb.run(
        vagaScope(slotId),
        async () => {
          const res = await fetch('/api/escalas/atribuir', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slotId, userId }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            return { ok: false, error: data.error || 'Não foi possível escalar o voluntário.' };
          }
          return { ok: true, message: `${volunteerName} escalado(a) em ${slot.slotTitle}.` };
        },
        {
          successScope: willDisappear ? scopes.page : vagaScope(slotId),
          retryable: true,
          fallbackError: 'Não foi possível escalar o voluntário.',
          networkError: 'Erro de comunicação ao atribuir escala.',
        }
      );
      if (!ok) return;

      // Atualização otimista da lista local; o refresh traz o estado real e alinha a aba Montagem.
      setSlots((prev) =>
        prev
          .map((s) =>
            s.slotId === slotId
              ? {
                  ...s,
                  currentAssignmentsCount: s.currentAssignmentsCount + 1,
                  suggestedCandidates: s.suggestedCandidates.filter((c) => c.userId !== userId),
                }
              : s
          )
          .filter((s) => s.currentAssignmentsCount < s.requiredCount || s.declinedAssignments.length > 0)
      );
      router.refresh();
    } finally {
      setLoadingSlotId(null);
    }
  };

  return (
    <div className="space-y-6" hidden={!active}>
      <p className="meta-text">
        Acompanhe vagas não preenchidas ou desmarcadas e veja sugestões inteligentes de voluntários disponíveis.
      </p>

      <ScopedFeedback feedback={fb} scope={scopes.page} />

      {openSlots === null ? (
        <div className="card p-8 text-center" role="status">
          <p className="meta-text">Carregando vagas abertas...</p>
        </div>
      ) : (
        <>
          {/* Barra de Filtro */}
          {departments.length > 1 && (
            <div className="card flex items-center justify-between gap-4 p-4">
              <label htmlFor="dept-filter" className="text-sm font-medium text-ink-muted">
                Filtrar por departamento:
              </label>
              <select
                id="dept-filter"
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                className="input min-h-touch w-auto py-2 text-sm"
              >
                <option value="todos">Todos os departamentos</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {filteredSlots.length === 0 ? (
            <div className="card space-y-2 p-8 text-center">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-success-soft text-success">
                <CheckCircle size={28} />
              </div>
              <h3 className="section-title">Nenhuma vaga aberta no momento</h3>
              <p className="meta-text">
                Todas as partes dos próximos programas estão preenchidas e com equipes completas.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSlots.map((slot) => {
                const { dateStr, timeStr } = formatScheduleDateTimePtBr(slot.startsAt, slot.endsAt);
                const isUrgent = new Date(slot.startsAt).getTime() - Date.now() < 48 * 60 * 60 * 1000;

                return (
                  <div
                    key={slot.slotId}
                    className={`card space-y-4 p-5 ${isUrgent ? 'border-warning-ink' : ''}`}
                  >
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-semibold text-ink">
                            {slot.programTitle} — {slot.slotTitle}
                          </span>
                          {slot.functionName && <span className="badge-soft">{slot.functionName}</span>}
                          <span className="badge-soft bg-warning-soft text-warning-ink">
                            Vaga aberta ({slot.currentAssignmentsCount}/{slot.requiredCount})
                          </span>
                          {isUrgent && (
                            <span className="badge-soft bg-danger-soft text-danger-ink">Urgente: menos de 48h</span>
                          )}
                        </div>
                        <p className="meta-text mt-1">
                          {slot.departmentName} • {dateStr} (<span className="tabular-nums">{timeStr}</span>)
                        </p>
                      </div>
                    </div>

                    {/* Erro ou sucesso da atribuição, junto da vaga */}
                    <ScopedFeedback feedback={fb} scope={vagaScope(slot.slotId)} />

                    {/* Voluntários que desmarcaram */}
                    {slot.declinedAssignments.length > 0 && (
                      <div className="space-y-1 rounded-surface bg-danger-soft p-4">
                        <p className="text-sm font-medium text-danger-ink">Desmarcação registrada:</p>
                        {slot.declinedAssignments.map((d) => (
                          <p key={d.id} className="text-sm text-danger-ink">
                            • <strong className="font-medium">{d.userName}</strong> desmarcou
                            {d.declinedReason ? `: "${d.declinedReason}"` : '.'}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Sugestões inteligentes de candidatos recomendados */}
                    <div className="space-y-3 border-t border-line pt-4">
                      <span className="block text-sm font-medium text-ink-muted">
                        Sugestões do motor de escala (disponíveis, sem conflito e dentro do limite):
                      </span>

                      {slot.suggestedCandidates.length === 0 ? (
                        <p className="meta-text">
                          Nenhum voluntário livre com a função necessária encontrado para este horário.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {slot.suggestedCandidates.map((candidate) => (
                            <div
                              key={candidate.userId}
                              className="card flex items-center justify-between gap-3 p-4"
                            >
                              <div className="min-w-0">
                                <span className="block text-sm font-medium text-ink">{candidate.userName}</span>
                                <span className="meta-text mt-0.5 block">
                                  {candidate.assignmentsLast60Days === 0
                                    ? 'Sem escalas nos últimos 60 dias'
                                    : `${candidate.assignmentsLast60Days} escala(s) nos últimos 60 dias`}
                                </span>
                              </div>

                              <button
                                type="button"
                                disabled={loadingSlotId === slot.slotId}
                                onClick={() => handleQuickAssign(slot, candidate.userId, candidate.userName)}
                                className="btn btn-primary btn-sm shrink-0"
                              >
                                {loadingSlotId === slot.slotId ? 'Escalando...' : 'Escalar agora'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

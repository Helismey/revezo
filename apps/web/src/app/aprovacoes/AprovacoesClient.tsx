'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Modal } from '@/components/Modal';
import { ScrollTabs } from '@/components/ScrollTabs';
import { InlineConfirm } from '@/components/InlineConfirm';
import { friendlyApiError } from '@/lib/api-error';
import {
  FieldError,
  ScopedFeedback,
  scopes,
  useScopedFeedback,
  type ActionOutcome,
} from '@/components/feedback';
import {
  UsersThree,
  CalendarCheck,
  ArrowsLeftRight,
  Check,
  PencilSimple,
  Phone,
  WhatsappLogo,
  Clock,
  Buildings,
} from '@/components/Icons';

export interface PendingUser {
  id: string;
  name: string;
  email: string;
  phonePrimary?: string | null;
  whatsapp?: string | null;
  birthDate?: string | null;
  createdAt: string;
}

export interface DepartmentWithFunctions {
  id: string;
  name: string;
  functions: { id: string; name: string }[];
}

export interface PendingScheduleAssignment {
  id: string;
  status: string;
  createdAt: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone?: string | null;
  slotId: string;
  slotTitle: string;
  startsAt: string;
  endsAt: string;
  departmentId: string;
  departmentName: string;
  functionId?: string | null;
  functionName?: string | null;
  programId: string;
  programTitle: string;
  programDate: string;
}

export interface ActiveVolunteerOption {
  id: string;
  name: string;
  departmentIds: string[];
}

/** Pedido de troca já aceito pelo colega, aguardando a decisão do aprovador. */
export interface PendingSwapApproval {
  id: string;
  requesterId: string;
  requesterName: string | null;
  targetUserId: string | null;
  targetUserName: string | null;
  reason?: string | null;
  updatedAt: string;
  programTitle: string;
  departmentName: string;
  functionName: string;
  startsAt: string;
}

export type ApprovalTabId = 'cadastros' | 'escalas' | 'trocas';

interface AprovacoesClientProps {
  currentUserId: string;
  /** Abas permitidas, decididas no servidor. Abas fora da lista nunca são renderizadas. */
  visibleTabs: ApprovalTabId[];
  counts: Record<ApprovalTabId, number>;
  activeTab: ApprovalTabId;
  // Dados só da aba ativa (as demais chegam `undefined`).
  pendingUsers?: PendingUser[];
  departments?: DepartmentWithFunctions[];
  pendingSchedules?: PendingScheduleAssignment[];
  activeVolunteers?: ActiveVolunteerOption[];
  pendingSwaps?: PendingSwapApproval[];
}

const TAB_LABEL: Record<ApprovalTabId, string> = {
  cadastros: 'Cadastros',
  escalas: 'Escalas preliminares',
  trocas: 'Trocas',
};

const AUTHOR_NOTICE = 'Você é o autor deste pedido';

function AuthorNotice({ children = AUTHOR_NOTICE }: { children?: React.ReactNode }) {
  return (
    <p data-segregacao="aviso" className="meta-text mt-1 text-warning-ink">
      {children}
    </p>
  );
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo',
  });
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

export function AprovacoesClient({
  currentUserId,
  visibleTabs,
  counts,
  activeTab: serverTab,
  pendingUsers,
  departments = [],
  pendingSchedules,
  activeVolunteers = [],
  pendingSwaps,
}: AprovacoesClientProps) {
  const router = useRouter();
  const fb = useScopedFeedback();
  const [, startTransition] = useTransition();
  const [tab, setTab] = useState<ApprovalTabId>(serverTab);

  // A URL (voltar/avançar, link com ?aba=) manda na aba; o clique atualiza o estado local na hora.
  // `router.refresh()` reexecuta a página na MESMA URL: sem `?aba=` o servidor reescolhe a aba pelas
  // contagens (tudo zerado cai em Cadastros) e isso não pode tirar a pessoa da aba onde ela agiu, nem
  // apagar a mensagem de sucesso. Por isso só sincroniza quando a URL pede uma aba ou quando o `?aba=` mudou.
  const abaNaUrl = useSearchParams().get('aba');
  const abaNaUrlAnterior = useRef(abaNaUrl);
  useEffect(() => {
    const urlMudou = abaNaUrlAnterior.current !== abaNaUrl;
    abaNaUrlAnterior.current = abaNaUrl;
    if (abaNaUrl || urlMudou) setTab(serverTab);
  }, [abaNaUrl, serverTab]);

  // Itens já tratados (resposta otimista). Sobrevivem a `router.refresh()` sem perder filtros e rascunhos.
  const [removedUsers, setRemovedUsers] = useState<Set<string>>(new Set());
  const [removedSchedules, setRemovedSchedules] = useState<Set<string>>(new Set());
  const [removedSwaps, setRemovedSwaps] = useState<Set<string>>(new Set());

  // Aba Cadastros: painel de aprovação aberto no próprio item
  const [openUserId, setOpenUserId] = useState<string | null>(null);
  const [targetDeptId, setTargetDeptId] = useState('');
  const [selectedFunctionIds, setSelectedFunctionIds] = useState<string[]>([]);

  // Aba Escalas
  const [selectedScheduleDeptId, setSelectedScheduleDeptId] = useState('');
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<Set<string>>(new Set());
  const [adjustingAssignment, setAdjustingAssignment] = useState<PendingScheduleAssignment | null>(null);
  const [newVolunteerId, setNewVolunteerId] = useState('');

  const users = useMemo(
    () => pendingUsers?.filter((u) => !removedUsers.has(u.id)),
    [pendingUsers, removedUsers],
  );
  const schedules = useMemo(
    () => pendingSchedules?.filter((s) => !removedSchedules.has(s.id)),
    [pendingSchedules, removedSchedules],
  );
  const swaps = useMemo(
    () => pendingSwaps?.filter((s) => !removedSwaps.has(s.id)),
    [pendingSwaps, removedSwaps],
  );

  // O contador da aba ativa acompanha a lista local; as demais vêm do servidor.
  const liveCounts: Record<ApprovalTabId, number> = {
    cadastros: tab === 'cadastros' && users ? users.length : counts.cadastros,
    escalas: tab === 'escalas' && schedules ? schedules.length : counts.escalas,
    trocas: tab === 'trocas' && swaps ? swaps.length : counts.trocas,
  };

  const scheduleDepartments = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of schedules ?? []) map.set(s.departmentId, s.departmentName);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [schedules]);

  // Se o departamento filtrado não tem mais pendências (acabaram de ser aprovadas), volta para "Todos".
  const deptFilter = scheduleDepartments.some((d) => d.id === selectedScheduleDeptId) ? selectedScheduleDeptId : '';

  const filteredSchedules = useMemo(() => {
    if (!schedules) return [];
    if (!deptFilter) return schedules;
    return schedules.filter((s) => s.departmentId === deptFilter);
  }, [schedules, deptFilter]);

  // A seleção só vale para o que ainda está na lista atual: itens já aprovados, rejeitados ou
  // escondidos pelo filtro de departamento não contam nem entram no "Aprovar selecionadas".
  const visibleSelectedSchedules = useMemo(
    () => filteredSchedules.filter((s) => selectedScheduleIds.has(s.id)),
    [filteredSchedules, selectedScheduleIds],
  );

  const eligibleVolunteers = useMemo(() => {
    if (!adjustingAssignment) return [];
    return activeVolunteers.filter((v) => v.departmentIds.includes(adjustingAssignment.departmentId));
  }, [adjustingAssignment, activeVolunteers]);

  const activeDept = departments.find((d) => d.id === targetDeptId);

  function selectTab(next: ApprovalTabId) {
    if (next === tab) return;
    fb.clearAll(); // a mensagem de uma aba não vaza para a outra
    setTab(next);
    startTransition(() => router.push(`/aprovacoes?aba=${next}`, { scroll: false }));
  }

  /**
   * Ação sobre itens com resposta otimista: o item sai da lista na hora; se a resposta falhar,
   * ele volta, o erro aparece NO item e "Tentar de novo" repete a mesma ação.
   */
  function runOptimistic(params: {
    scope: string;
    successScope: string;
    ids: string[];
    setRemoved: React.Dispatch<React.SetStateAction<Set<string>>>;
    request: () => Promise<Response>;
    successMessage: (data: { message?: string }) => string;
    fallbackError: string;
    networkError?: string;
    onSuccess?: () => void;
  }) {
    const mark = (on: boolean) =>
      params.setRemoved((prev) => {
        const next = new Set(prev);
        params.ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
        return next;
      });

    return fb.run(
      params.scope,
      async (): Promise<ActionOutcome> => {
        mark(true);
        try {
          const res = await params.request();
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.success) {
            mark(false);
            return { ok: false, error: friendlyApiError(res.status, data?.error, params.fallbackError) };
          }
          params.onSuccess?.();
          router.refresh();
          return { ok: true, message: params.successMessage(data) };
        } catch (err) {
          mark(false);
          throw err;
        }
      },
      {
        successScope: params.successScope,
        retryable: true,
        fallbackError: params.fallbackError,
        networkError: params.networkError ?? params.fallbackError,
      },
    );
  }

  const post = (url: string, method: string, body: unknown) => () =>
    fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // ---- Cadastros ----

  function openApproval(user: PendingUser) {
    // Sugere o departamento quando o aprovador só tem um; com vários, a escolha é obrigatória.
    setOpenUserId(user.id);
    setTargetDeptId(departments.length === 1 ? departments[0].id : '');
    setSelectedFunctionIds([]);
    fb.clearTree(scopes.item(`cadastro-${user.id}`));
  }

  function approveUser(user: PendingUser) {
    const scope = scopes.item(`cadastro-${user.id}`);
    if (!targetDeptId) {
      fb.error(scopes.field('departamento', scope), 'Escolha o departamento inicial.');
      return;
    }
    const body = { userId: user.id, departmentId: targetDeptId, functionIds: selectedFunctionIds };
    return runOptimistic({
      scope,
      successScope: scopes.tab('cadastros'),
      ids: [user.id],
      setRemoved: setRemovedUsers,
      request: post('/api/aprovacoes/aprovar', 'POST', body),
      successMessage: () => `Cadastro de ${user.name} aprovado`,
      fallbackError: 'Erro ao aprovar cadastro.',
      networkError: 'Erro de comunicação ao aprovar cadastro.',
      onSuccess: () => setOpenUserId((cur) => (cur === user.id ? null : cur)),
    });
  }

  function rejectUser(user: PendingUser) {
    return runOptimistic({
      scope: scopes.item(`cadastro-${user.id}`),
      successScope: scopes.tab('cadastros'),
      ids: [user.id],
      setRemoved: setRemovedUsers,
      request: post('/api/aprovacoes/rejeitar', 'POST', { userId: user.id }),
      successMessage: () => `Cadastro de ${user.name} rejeitado`,
      fallbackError: 'Erro ao rejeitar cadastro.',
    });
  }

  // ---- Escalas preliminares ----

  function toggleSchedule(id: string) {
    setSelectedScheduleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllSchedules() {
    setSelectedScheduleIds(
      visibleSelectedSchedules.length === filteredSchedules.length
        ? new Set()
        : new Set(filteredSchedules.map((s) => s.id)),
    );
  }

  function approveSchedules(list: PendingScheduleAssignment[], scope: string) {
    const ids = list.map((s) => s.id);
    return runOptimistic({
      scope,
      successScope: scopes.tab('escalas'),
      ids,
      setRemoved: setRemovedSchedules,
      request: post('/api/escalas/aprovar', 'POST', { assignmentIds: ids }),
      successMessage: (data) =>
        list.length === 1
          ? `Escala de ${list[0].userName} aprovada`
          : data.message || `${list.length} escalas aprovadas`,
      fallbackError: 'Erro ao aprovar escalas.',
      networkError: 'Falha de comunicação ao aprovar escalas.',
      onSuccess: () =>
        setSelectedScheduleIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        }),
    });
  }

  function rejectSchedule(asg: PendingScheduleAssignment, reason?: string) {
    return runOptimistic({
      scope: scopes.item(`escala-${asg.id}`),
      successScope: scopes.tab('escalas'),
      ids: [asg.id],
      setRemoved: setRemovedSchedules,
      request: post('/api/escalas/aprovar', 'DELETE', {
        assignmentIds: [asg.id],
        reason: reason || 'Rejeitado pelo líder do departamento',
      }),
      successMessage: () => `Escala de ${asg.userName} rejeitada e vaga reaberta`,
      fallbackError: 'Erro ao rejeitar escalas.',
    });
  }

  const MODAL_AJUSTAR = 'ajustar-escala';

  // Estável: o Modal reexecuta o efeito de foco quando `onClose` muda de identidade.
  const closeAdjust = useCallback(() => {
    setAdjustingAssignment(null);
    setNewVolunteerId('');
    fb.clearModal(MODAL_AJUSTAR);
  }, [fb]);

  async function adjustAndApprove() {
    const asg = adjustingAssignment;
    if (!asg || !newVolunteerId) return;
    const ok = await fb.run(
      scopes.modal(MODAL_AJUSTAR),
      async () => {
        const res = await fetch('/api/escalas/aprovar', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assignmentId: asg.id, newUserId: newVolunteerId }),
        });
        const data = await res.json();
        return res.ok && data.success
          ? { ok: true, message: `Escala de ${asg.userName} ajustada e aprovada` }
          : { ok: false, error: data.error };
      },
      {
        successScope: scopes.tab('escalas'),
        fallbackError: 'Erro ao ajustar escala.',
        networkError: 'Erro ao comunicar ajuste da escala.',
      },
    );
    if (ok) {
      setRemovedSchedules((prev) => new Set(prev).add(asg.id));
      closeAdjust();
      router.refresh();
    }
  }

  // ---- Trocas ----

  function reviewSwap(swap: PendingSwapApproval, action: 'APPROVE' | 'REJECT', notes?: string) {
    const nome = swap.requesterName ?? 'colega';
    return runOptimistic({
      scope: scopes.item(`troca-${swap.id}`),
      successScope: scopes.tab('trocas'),
      ids: [swap.id],
      setRemoved: setRemovedSwaps,
      request: post('/api/trocas/aprovar', 'POST', { swapRequestId: swap.id, action, notes }),
      successMessage: () => (action === 'APPROVE' ? `Troca de ${nome} aprovada` : `Troca de ${nome} rejeitada`),
      fallbackError: 'Erro ao revisar troca.',
      networkError: 'Erro de conexão ao revisar troca.',
    });
  }

  const tabIcon = (id: ApprovalTabId) => {
    const weight = tab === id ? 'fill' : 'regular';
    if (id === 'cadastros') return <UsersThree size={18} weight={weight} />;
    if (id === 'escalas') return <CalendarCheck size={18} weight={weight} />;
    return <ArrowsLeftRight size={18} weight={weight} />;
  };

  const loadingTab = (
    <div className="meta-text py-12 text-center" role="status">
      Carregando...
    </div>
  );

  return (
    <div className="space-y-6">
      <ScopedFeedback feedback={fb} scope={scopes.page} />

      <ScrollTabs ariaLabel="Seções de aprovações">
        {visibleTabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`aba-${id}`}
            aria-selected={tab === id}
            aria-controls={`painel-${id}`}
            onClick={() => selectTab(id)}
            className={`tab whitespace-nowrap ${tab === id ? 'border-ink text-ink' : ''}`}
          >
            {tabIcon(id)}
            <span>{TAB_LABEL[id]}</span>
            <span className="badge-soft tabular-nums" aria-label={`${liveCounts[id]} pendentes`}>
              {liveCounts[id]}
            </span>
          </button>
        ))}
      </ScrollTabs>

      {/* ABA: CADASTROS */}
      {tab === 'cadastros' && (
        <div id="painel-cadastros" role="tabpanel" aria-labelledby="aba-cadastros" className="space-y-4">
          <ScopedFeedback feedback={fb} scope={scopes.tab('cadastros')} />
          {!users ? (
            loadingTab
          ) : users.length === 0 ? (
            <div className="card p-8 text-center">
              <p className="meta-text">Não há cadastros pendentes de aprovação no momento.</p>
            </div>
          ) : (
            <div className="card divide-y divide-line-soft overflow-hidden">
              {users.map((user) => {
                const itemScope = scopes.item(`cadastro-${user.id}`);
                const isOpen = openUserId === user.id;
                const deptFieldScope = scopes.field('departamento', itemScope);
                return (
                  <div key={user.id} className="space-y-3 p-4 sm:p-6">
                    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                      <div>
                        <h3 className="text-base font-semibold text-ink">{user.name}</h3>
                        <p className="meta-text mt-0.5">{user.email}</p>
                        <div className="meta-text mt-2 flex flex-wrap items-center gap-4">
                          {user.phonePrimary && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={14} className="shrink-0 text-ink-muted" />
                              <span className="tabular-nums">{user.phonePrimary}</span>
                            </span>
                          )}
                          {user.whatsapp && (
                            <span className="inline-flex items-center gap-1">
                              <WhatsappLogo size={14} className="shrink-0 text-ink-muted" />
                              <span className="tabular-nums">{user.whatsapp}</span>
                            </span>
                          )}
                          {user.birthDate && (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={14} className="shrink-0 text-ink-muted" />
                              Nasc: <span className="tabular-nums">{new Date(user.birthDate).toLocaleDateString('pt-BR')}</span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock size={14} className="shrink-0 text-ink-muted" />
                            Solicitado em: <span className="tabular-nums">{new Date(user.createdAt).toLocaleDateString('pt-BR')}</span>
                          </span>
                        </div>
                        {user.id === currentUserId && <AuthorNotice />}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isOpen && (
                          <button type="button" onClick={() => openApproval(user)} className="btn btn-primary btn-sm">
                            <Check size={16} weight="bold" /> Vincular & Aprovar
                          </button>
                        )}
                        <InlineConfirm
                          triggerLabel="Rejeitar"
                          question={`Rejeitar o cadastro de ${user.name}?`}
                          confirmLabel="Confirmar rejeição"
                          onConfirm={() => void rejectUser(user)}
                        />
                      </div>
                    </div>

                    {isOpen && (
                      <div className="panel-soft space-y-4 p-4" role="group" aria-label={`Aprovar ${user.name}`}>
                        <p className="meta-text">
                          Defina o departamento e as funções iniciais de{' '}
                          <strong className="font-semibold text-ink">{user.name}</strong>.
                        </p>
                        <div>
                          <label htmlFor={`aprovar-departamento-${user.id}`} className="field-label">
                            Departamento Inicial *
                          </label>
                          <select
                            id={`aprovar-departamento-${user.id}`}
                            value={targetDeptId}
                            {...fb.fieldProps('departamento', itemScope)}
                            onChange={(e) => {
                              setTargetDeptId(e.target.value);
                              setSelectedFunctionIds([]);
                              fb.clear(deptFieldScope);
                            }}
                            className="input"
                          >
                            <option value="">Selecione um departamento...</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                          <FieldError feedback={fb} name="departamento" parent={itemScope} />
                        </div>

                        {activeDept && activeDept.functions.length > 0 && (
                          <div>
                            <span className="field-label">Funções Habilitadas (opcional)</span>
                            <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pt-1">
                              {activeDept.functions.map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  aria-pressed={selectedFunctionIds.includes(f.id)}
                                  onClick={() =>
                                    setSelectedFunctionIds((prev) =>
                                      prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id],
                                    )
                                  }
                                  className={`btn btn-sm btn-pill ${
                                    selectedFunctionIds.includes(f.id) ? 'btn-primary' : 'btn-secondary'
                                  }`}
                                >
                                  {f.name}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
                          <button type="button" onClick={() => setOpenUserId(null)} className="btn btn-secondary btn-sm">
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => void approveUser(user)}
                            className="btn btn-primary btn-sm"
                          >
                            Confirmar Aprovação
                          </button>
                        </div>
                      </div>
                    )}

                    <ScopedFeedback feedback={fb} scope={itemScope} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ABA: ESCALAS PRELIMINARES */}
      {tab === 'escalas' && (
        <div id="painel-escalas" role="tabpanel" aria-labelledby="aba-escalas" className="space-y-4">
          <ScopedFeedback feedback={fb} scope={scopes.tab('escalas')} />
          {!schedules ? (
            loadingTab
          ) : (
            <>
              <div className="card flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <label htmlFor="dept-filter" className="meta-text shrink-0 font-medium">
                    Departamento:
                  </label>
                  <select
                    id="dept-filter"
                    value={deptFilter}
                    onChange={(e) => setSelectedScheduleDeptId(e.target.value)}
                    className="input"
                  >
                    <option value="">Todos ({schedules.length})</option>
                    {scheduleDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                {filteredSchedules.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={toggleAllSchedules} className="btn btn-secondary btn-sm">
                      {visibleSelectedSchedules.length === filteredSchedules.length ? 'Desmarcar Todas' : 'Selecionar Todas'}
                    </button>
                    {visibleSelectedSchedules.length > 0 && (
                      <InlineConfirm
                        variant="primary"
                        triggerClassName="btn btn-primary btn-sm"
                        triggerLabel={
                          <>
                            <Check size={16} weight="bold" />
                            <span>Aprovar Selecionadas ({visibleSelectedSchedules.length})</span>
                          </>
                        }
                        question={`Aprovar ${visibleSelectedSchedules.length} escala(s) selecionada(s)?`}
                        confirmLabel="Confirmar aprovação"
                        onConfirm={() =>
                          void approveSchedules(visibleSelectedSchedules, scopes.item('escalas-lote'))
                        }
                      />
                    )}
                  </div>
                )}
              </div>
              <ScopedFeedback feedback={fb} scope={scopes.item('escalas-lote')} />

              {filteredSchedules.length === 0 ? (
                <div className="card p-8 text-center">
                  <p className="meta-text">
                    Nenhuma escala preliminar aguardando aprovação para os seus departamentos.
                  </p>
                </div>
              ) : (
                <div className="card divide-y divide-line-soft overflow-hidden">
                  {filteredSchedules.map((asg) => {
                    const isSelected = selectedScheduleIds.has(asg.id);
                    const itemScope = scopes.item(`escala-${asg.id}`);
                    return (
                      <div
                        key={asg.id}
                        className={`space-y-3 p-4 transition-colors sm:p-6 ${isSelected ? 'bg-surface-soft' : ''}`}
                      >
                        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                          <div className="flex items-start gap-3">
                            <label className="-ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSchedule(asg.id)}
                                aria-label={`Selecionar escala de ${asg.userName}`}
                                className="h-5 w-5 cursor-pointer accent-primary"
                              />
                            </label>

                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-base font-semibold text-ink">{asg.userName}</span>
                                <span className="badge-soft">Aguardando Seu Aval</span>
                              </div>
                              <p className="flex items-center gap-1 text-sm font-medium text-ink">
                                <Buildings size={14} className="shrink-0 text-ink-muted" />
                                <span>{asg.departmentName} — {asg.functionName || asg.slotTitle}</span>
                              </p>
                              <p className="meta-text">
                                Culto: <strong className="font-medium text-ink">{asg.programTitle}</strong> • {fmtDate(asg.startsAt)}{' '}
                                às <span className="tabular-nums">{fmtTime(asg.startsAt)}</span> até{' '}
                                <span className="tabular-nums">{fmtTime(asg.endsAt)}</span>
                              </p>
                              <p className="meta-text">
                                {asg.userEmail} {asg.userPhone ? `• ${asg.userPhone}` : ''}
                              </p>
                              {/* O sistema ainda não guarda quem gerou a escala; só o caso em que o aprovador é o escalado. */}
                              {asg.userId === currentUserId && <AuthorNotice>Você está nesta escala preliminar</AuthorNotice>}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void approveSchedules([asg], itemScope)}
                              className="btn btn-primary btn-sm"
                            >
                              <Check size={16} weight="bold" /> Aprovar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustingAssignment(asg);
                                setNewVolunteerId('');
                              }}
                              className="btn btn-secondary btn-sm"
                            >
                              <PencilSimple size={16} /> Ajustar Voluntário
                            </button>
                            <InlineConfirm
                              triggerLabel="Rejeitar"
                              question={`Rejeitar e remover a escala de ${asg.userName}? A vaga será reaberta.`}
                              confirmLabel="Confirmar rejeição"
                              withReason
                              reasonMaxLength={200}
                              reasonPlaceholder="Ex.: Voluntário indisponível nesta data"
                              onConfirm={(reason) => void rejectSchedule(asg, reason)}
                            />
                          </div>
                        </div>
                        <ScopedFeedback feedback={fb} scope={itemScope} />
                      </div>
                    );
                  })}
                </div>
              )}

              <Modal
                isOpen={!!adjustingAssignment}
                onClose={closeAdjust}
                title="Ajustar Escala Preliminar"
                maxWidthClass="max-w-md"
              >
                {adjustingAssignment && (
                  <>
                    <ScopedFeedback feedback={fb} scope={scopes.modal(MODAL_AJUSTAR)} />
                    <p className="meta-text">
                      Substitua o voluntário sugerido (<strong className="font-semibold text-ink">{adjustingAssignment.userName}</strong>) para a vaga de{' '}
                      <strong className="font-semibold text-ink">{adjustingAssignment.functionName || adjustingAssignment.slotTitle}</strong> no culto{' '}
                      <em>{adjustingAssignment.programTitle}</em>.
                    </p>
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="ajustar-voluntario" className="field-label">
                          Selecione o Novo Voluntário do Departamento *
                        </label>
                        <select
                          id="ajustar-voluntario"
                          value={newVolunteerId}
                          onChange={(e) => {
                            setNewVolunteerId(e.target.value);
                            fb.clear(scopes.modal(MODAL_AJUSTAR));
                          }}
                          className="input"
                        >
                          <option value="">Selecione um voluntário...</option>
                          {eligibleVolunteers.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
                        <button type="button" onClick={closeAdjust} className="btn btn-secondary btn-sm">
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={!newVolunteerId}
                          onClick={() => void adjustAndApprove()}
                          className="btn btn-primary btn-sm"
                        >
                          <Check size={16} weight="bold" />
                          Salvar & Aprovar Escala
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </Modal>
            </>
          )}
        </div>
      )}

      {/* ABA: TROCAS */}
      {tab === 'trocas' && (
        <div id="painel-trocas" role="tabpanel" aria-labelledby="aba-trocas" className="space-y-4">
          <ScopedFeedback feedback={fb} scope={scopes.tab('trocas')} />
          {!swaps ? (
            loadingTab
          ) : swaps.length === 0 ? (
            <div className="card meta-text p-8 text-center">
              Nenhum pedido de troca aguardando sua aprovação no momento.
            </div>
          ) : (
            swaps.map((item) => {
              const itemScope = scopes.item(`troca-${item.id}`);
              const isRequester = item.requesterId === currentUserId;
              const isTarget = !isRequester && item.targetUserId === currentUserId;
              return (
                <div key={item.id} className="card space-y-3 p-5">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div>
                      <span className="badge-soft bg-warning-soft text-warning-ink">
                        Aguardando Aprovação do Gestor
                      </span>
                      <h3 className="mt-1 text-lg font-semibold text-ink">{item.programTitle}</h3>
                      <p className="meta-text">
                        {item.departmentName} • {item.functionName}
                      </p>
                    </div>
                    <div className="meta-text tabular-nums sm:text-right">
                      {fmtDate(item.startsAt)} • {fmtTime(item.startsAt)}
                    </div>
                  </div>

                  <div className="panel-soft flex flex-col items-start justify-between gap-3 p-4 text-sm sm:flex-row sm:items-center">
                    <div>
                      <p className="text-ink">
                        <strong className="font-medium">Solicitante:</strong> {item.requesterName}
                      </p>
                      <p className="text-ink">
                        <strong className="font-medium">Substituto voluntário:</strong> {item.targetUserName || 'Qualquer voluntário'}
                      </p>
                      {item.reason && (
                        <p className="meta-text mt-1">Motivo informado: &quot;{item.reason}&quot;</p>
                      )}
                      {isRequester && <AuthorNotice />}
                      {isTarget && <AuthorNotice>Você é o substituto indicado neste pedido</AuthorNotice>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => void reviewSwap(item, 'APPROVE')}
                        className="btn btn-primary btn-sm"
                      >
                        Aprovar Troca
                      </button>
                      <InlineConfirm
                        triggerLabel="Rejeitar"
                        triggerClassName="btn btn-secondary btn-sm"
                        question={`Rejeitar a troca de ${item.requesterName ?? 'colega'}?`}
                        confirmLabel="Confirmar rejeição"
                        withReason
                        reasonLabel="Motivo da rejeição (opcional)"
                        reasonPlaceholder="Ex.: Conflito de escala na equipe..."
                        onConfirm={(notes) => void reviewSwap(item, 'REJECT', notes)}
                      />
                    </div>
                  </div>

                  <ScopedFeedback feedback={fb} scope={itemScope} />
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import {
  DownloadSimple,
  ChartBar,
  Clock,
  CheckCircle,
  XCircle,
  ArrowsLeftRight,
  UserCheck,
  Funnel,
  ArrowsClockwise,
} from '@/components/Icons';
import { ScrollTabs } from '@/components/ScrollTabs';

interface DepartmentOption {
  id: string;
  name: string;
}

interface VolunteerStat {
  userId: string;
  name: string;
  email: string;
  departmentNames: string[];
  totalScheduled: number;
  confirmed: number;
  declined: number;
  substituted: number;
  pending: number;
  lastServedAt: Date | string | null;
}

interface ReportData {
  period: {
    from: string;
    to: string;
  };
  totals: {
    totalAssignments: number;
    confirmedCount: number;
    declinedCount: number;
    substitutedCount: number;
    pendingCount: number;
    confirmationRate: number;
  };
  volunteers: VolunteerStat[];
}

export interface ScheduleHistoryEventItem {
  id: string;
  timestamp: string | Date;
  eventType: 'ASSIGNED' | 'CONFIRMED' | 'DECLINED' | 'SUBSTITUTED' | 'SWAP_REQUEST';
  actionLabel: string;
  actionCode: string;
  actor: {
    id: string | null;
    name: string;
    isSystem: boolean;
  };
  volunteer: {
    id: string;
    name: string;
    email: string;
  };
  substitute?: {
    id: string;
    name: string;
    email: string;
  } | null;
  slot: {
    id: string;
    title: string;
    startsAt: string | Date;
    endsAt: string | Date;
    programTitle: string;
    departmentName: string;
    functionName?: string | null;
  };
  details: {
    reason?: string | null;
    notes?: string | null;
    status?: string | null;
  };
}

interface HistoryData {
  events: ScheduleHistoryEventItem[];
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasMore: boolean;
  };
}

interface HistoricoClientProps {
  isAdmin: boolean;
  departments: DepartmentOption[];
  initialReport: ReportData;
  initialHistory: HistoryData;
  initialDepartmentId: string;
}

// Cada aba tem o próprio escopo de erro: um erro de uma aba nunca aparece na outra.
const REPORT_SCOPE = scopes.tab('participacao');
const TIMELINE_SCOPE = scopes.tab('timeline');
const EXPORT_SCOPE = scopes.item('exportar');

export default function HistoricoClient({
  isAdmin,
  departments,
  initialReport,
  initialHistory,
  initialDepartmentId,
}: HistoricoClientProps) {
  // Aba ativa: 'participacao' | 'timeline'
  const [activeTab, setActiveTab] = useState<'participacao' | 'timeline'>('participacao');

  const [selectedDeptId, setSelectedDeptId] = useState(initialDepartmentId);
  const [periodDays, setPeriodDays] = useState<'30' | '90' | '180' | '365'>('90');
  const [report, setReport] = useState<ReportData>(initialReport);
  const [history, setHistory] = useState<HistoryData>(initialHistory);
  const [historyEventType, setHistoryEventType] = useState<string>('ALL');

  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const fb = useScopedFeedback();

  // Calcula datas a partir dos dias selecionados
  function calculatePeriod(days: number) {
    const to = new Date();
    const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return {
      from: from.toISOString(),
      to: to.toISOString(),
    };
  }

  async function fetchReport(deptId: string, daysStr: '30' | '90' | '180' | '365') {
    setLoading(true);
    fb.clear(REPORT_SCOPE);
    try {
      const { from, to } = calculatePeriod(parseInt(daysStr, 10));
      const params = new URLSearchParams({
        from,
        to,
        ...(deptId ? { departmentId: deptId } : {}),
      });

      const res = await fetch(`/api/relatorios/participacao?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setReport(data.data);
      } else {
        fb.error(REPORT_SCOPE, data.error || 'Erro ao carregar dados do relatório');
      }
    } catch {
      fb.error(REPORT_SCOPE, 'Erro de conexão ao buscar histórico');
    } finally {
      setLoading(false);
    }
  }

  async function fetchHistory(
    deptId: string,
    daysStr: '30' | '90' | '180' | '365',
    eventType: string,
    page = 1
  ) {
    setLoading(true);
    fb.clear(TIMELINE_SCOPE);
    try {
      const { from, to } = calculatePeriod(parseInt(daysStr, 10));
      const params = new URLSearchParams({
        from,
        to,
        page: page.toString(),
        limit: '50',
        ...(deptId ? { departmentId: deptId } : {}),
        ...(eventType !== 'ALL' ? { eventType } : {}),
      });

      const res = await fetch(`/api/relatorios/historico-escalas?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setHistory(data);
      } else {
        fb.error(TIMELINE_SCOPE, data.error || 'Erro ao carregar histórico de escalas');
      }
    } catch {
      fb.error(TIMELINE_SCOPE, 'Erro de conexão ao buscar linha do tempo de escalas');
    } finally {
      setLoading(false);
    }
  }

  function handleDeptChange(deptId: string) {
    setSelectedDeptId(deptId);
    if (activeTab === 'participacao') {
      fetchReport(deptId, periodDays);
    } else {
      fetchHistory(deptId, periodDays, historyEventType, 1);
    }
  }

  function handlePeriodChange(days: '30' | '90' | '180' | '365') {
    setPeriodDays(days);
    if (activeTab === 'participacao') {
      fetchReport(selectedDeptId, days);
    } else {
      fetchHistory(selectedDeptId, days, historyEventType, 1);
    }
  }

  function handleEventTypeChange(eventType: string) {
    setHistoryEventType(eventType);
    fetchHistory(selectedDeptId, periodDays, eventType, 1);
  }

  function handleExportCsv() {
    const { from, to } = calculatePeriod(parseInt(periodDays, 10));
    if (activeTab === 'participacao') {
      const params = new URLSearchParams({
        from,
        to,
        format: 'csv',
        ...(selectedDeptId ? { departmentId: selectedDeptId } : {}),
      });
      window.open(`/api/relatorios/participacao?${params.toString()}`, '_blank');
      fb.success(EXPORT_SCOPE, 'Exportação da planilha de participação registrada na trilha de auditoria.');
    } else {
      const params = new URLSearchParams({
        from,
        to,
        format: 'csv',
        ...(selectedDeptId ? { departmentId: selectedDeptId } : {}),
        ...(historyEventType !== 'ALL' ? { eventType: historyEventType } : {}),
      });
      window.open(`/api/relatorios/historico-escalas?${params.toString()}`, '_blank');
      fb.success(EXPORT_SCOPE, 'Exportação do histórico detalhado de escalas registrada na trilha de auditoria.');
    }
    setTimeout(() => fb.clear(EXPORT_SCOPE), 8000);
  }

  // Filtragem de voluntários por busca textual
  const filteredVolunteers = report.volunteers.filter(
    (v) =>
      v.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      v.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Filtragem de eventos de histórico por busca textual
  const filteredHistoryEvents = history.events.filter(
    (ev) =>
      ev.volunteer.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ev.volunteer.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (ev.substitute && ev.substitute.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      ev.slot.programTitle.toLowerCase().includes(searchQuery.toLowerCase())
  );

  function getHistoryEventIcon(eventType: string) {
    switch (eventType) {
      case 'CONFIRMED':
        return <CheckCircle size={16} className="text-success-ink" weight="bold" />;
      case 'DECLINED':
        return <XCircle size={16} className="text-danger-ink" weight="bold" />;
      case 'SUBSTITUTED':
        return <ArrowsLeftRight size={16} className="text-warning-ink" weight="bold" />;
      default:
        return <UserCheck size={16} className="text-ink" weight="bold" />;
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="page-title">
            Histórico e Participação
          </h1>
          <p className="meta-text mt-1">
            Acompanhe o engajamento da equipe, comparecimento e a linha do tempo de quem foi escalado, confirmou ou foi substituído.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="btn btn-secondary btn-sm self-start sm:self-auto"
        >
          <DownloadSimple size={18} className="shrink-0" />
          {activeTab === 'participacao' ? 'Exportar Relatório (CSV)' : 'Exportar Histórico (CSV)'}
        </button>
      </div>

      <ScopedFeedback feedback={fb} scope={EXPORT_SCOPE} />
      <ScopedFeedback
        feedback={fb}
        scope={activeTab === 'participacao' ? REPORT_SCOPE : TIMELINE_SCOPE}
      />

      {/* Navegação por Abas */}
      <ScrollTabs ariaLabel="Seções do histórico">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'participacao'}
          onClick={() => {
            fb.clearAll();
            setActiveTab('participacao');
            fetchReport(selectedDeptId, periodDays);
          }}
          className="tab"
        >
          <ChartBar size={18} />
          Relatório de Participação
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          onClick={() => {
            fb.clearAll();
            setActiveTab('timeline');
            fetchHistory(selectedDeptId, periodDays, historyEventType, 1);
          }}
          className="tab"
        >
          <Clock size={18} />
          Linha do Tempo de Escalas
        </button>
      </ScrollTabs>

      {/* Barra de Filtros */}
      <div className="card flex flex-col items-stretch justify-between gap-4 p-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          {/* Seletor de Departamento */}
          <div>
            <label htmlFor="hist-dept" className="field-label">
              Departamento
            </label>
            <select
              id="hist-dept"
              value={selectedDeptId}
              onChange={(e) => handleDeptChange(e.target.value)}
              className="input min-h-touch py-2 text-sm"
            >
              {isAdmin && <option value="">Todos os Departamentos</option>}
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Seletor de Período */}
          <div>
            <label htmlFor="hist-period" className="field-label">
              Período
            </label>
            <select
              id="hist-period"
              value={periodDays}
              onChange={(e) => handlePeriodChange(e.target.value as any)}
              className="input min-h-touch py-2 text-sm"
            >
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="180">Últimos 6 meses</option>
              <option value="365">Último ano</option>
            </select>
          </div>

          {/* Seletor de Tipo de Evento (Visível na aba de linha do tempo) */}
          {activeTab === 'timeline' && (
            <div>
              <label htmlFor="hist-type" className="field-label">
                Tipo de Ação
              </label>
              <select
                id="hist-type"
                value={historyEventType}
                onChange={(e) => handleEventTypeChange(e.target.value)}
                className="input min-h-touch py-2 text-sm"
              >
                <option value="ALL">Todas as Ações</option>
                <option value="ASSIGNED">Escalados</option>
                <option value="CONFIRMED">Presenças Confirmadas</option>
                <option value="DECLINED">Desmarcações / Recusas</option>
                <option value="SUBSTITUTED">Substituições</option>
                <option value="SWAP">Pedidos de Troca</option>
              </select>
            </div>
          )}
        </div>

        {/* Busca por voluntário */}
        <div className="w-full sm:w-64">
          <label htmlFor="hist-search" className="field-label">
            Buscar Voluntário
          </label>
          <input
            id="hist-search"
            type="text"
            placeholder="Nome ou e-mail..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input min-h-touch py-2 text-sm"
          />
        </div>
      </div>

      {/* CONTEÚDO DA ABA 1: RELATÓRIO DE PARTICIPAÇÃO */}
      {activeTab === 'participacao' && (
        <div className="space-y-6">
          {/* Cards de Métricas e Indicadores */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="card p-5">
              <span className="meta-text mb-1 block">
                Total de Escalas
              </span>
              <span className="text-[28px] font-semibold tabular-nums text-ink">
                {report.totals.totalAssignments}
              </span>
              <span className="meta-text mt-1 block">escalas no período</span>
            </div>

            <div className="card p-5">
              <span className="meta-text mb-1 block">
                Comparecimento
              </span>
              <span className="text-[28px] font-semibold tabular-nums text-success-ink">
                {report.totals.confirmationRate}%
              </span>
              <span className="meta-text mt-1 block">
                {report.totals.confirmedCount} presenças confirmadas
              </span>
            </div>

            <div className="card p-5">
              <span className="meta-text mb-1 block">
                Desmarcações
              </span>
              <span className="text-[28px] font-semibold tabular-nums text-danger-ink">
                {report.totals.declinedCount}
              </span>
              <span className="meta-text mt-1 block">imprevistos informados</span>
            </div>

            <div className="card p-5">
              <span className="meta-text mb-1 block">
                Substituições
              </span>
              <span className="text-[28px] font-semibold tabular-nums text-warning-ink">
                {report.totals.substitutedCount}
              </span>
              <span className="meta-text mt-1 block">vagas realocadas</span>
            </div>
          </div>

          {/* Tabela de Participação por Voluntário */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line p-4">
              <h2 className="section-title">Engajamento por Voluntário</h2>
              <span className="meta-text">
                {filteredVolunteers.length} voluntários com atividade
              </span>
            </div>

            {loading ? (
              <div className="meta-text py-12 text-center">Atualizando dados...</div>
            ) : filteredVolunteers.length === 0 ? (
              <div className="meta-text py-12 text-center">
                Nenhum registro encontrado para os filtros selecionados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line bg-surface-soft text-xs font-medium text-ink-muted">
                    <tr>
                      <th className="py-3 px-4">Voluntário</th>
                      <th className="py-3 px-4">Departamentos</th>
                      <th className="py-3 px-4 text-center">Total</th>
                      <th className="py-3 px-4 text-center text-success-ink">Confirmadas</th>
                      <th className="py-3 px-4 text-center text-danger-ink">Recusadas</th>
                      <th className="py-3 px-4 text-center text-warning-ink">Substituídas</th>
                      <th className="py-3 px-4 text-right">Taxa de Presença</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredVolunteers.map((vol) => {
                      const rate =
                        vol.totalScheduled > 0
                          ? Math.round((vol.confirmed / vol.totalScheduled) * 100)
                          : 0;

                      return (
                        <tr key={vol.userId}>
                          <td className="px-4 py-3.5 font-medium text-ink">
                            <div>{vol.name}</div>
                            <div className="text-xs text-ink-muted font-normal">{vol.email}</div>
                          </td>
                          <td className="meta-text px-4 py-3.5">
                            {vol.departmentNames.join(', ')}
                          </td>
                          <td className="px-4 py-3.5 text-center font-medium tabular-nums text-ink">
                            {vol.totalScheduled}
                          </td>
                          <td className="px-4 py-3.5 text-center font-medium tabular-nums text-success-ink">
                            {vol.confirmed}
                          </td>
                          <td className="px-4 py-3.5 text-center font-medium tabular-nums text-danger-ink">
                            {vol.declined}
                          </td>
                          <td className="px-4 py-3.5 text-center font-medium tabular-nums text-warning-ink">
                            {vol.substituted}
                          </td>
                          <td className="px-4 py-3.5 text-right font-medium text-ink">
                            <span
                              className={`badge-soft tabular-nums ${
                                rate >= 80
                                  ? 'bg-success-soft text-success-ink'
                                  : rate >= 50
                                  ? 'bg-warning-soft text-warning-ink'
                                  : 'bg-danger-soft text-danger-ink'
                              }`}
                            >
                              {rate}%
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONTEÚDO DA ABA 2: LINHA DO TEMPO DE ESCALAS */}
      {activeTab === 'timeline' && (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line p-4">
            <div>
              <h2 className="section-title">
                Histórico Detalhado de Escalas
              </h2>
              <p className="meta-text mt-0.5">
                Quem foi escalado, confirmou, recusou, foi substituído e por quem.
              </p>
            </div>
            <span className="badge-soft tabular-nums">
              Total: {history.pagination.totalCount} eventos
            </span>
          </div>

          {loading ? (
            <div className="meta-text py-16 text-center">
              Carregando linha do tempo...
            </div>
          ) : filteredHistoryEvents.length === 0 ? (
            <div className="meta-text py-16 text-center">
              Nenhum evento registrado para o período e departamento selecionados.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {filteredHistoryEvents.map((ev) => {
                const evDate = new Date(ev.timestamp);
                const slotDate = new Date(ev.slot.startsAt);

                return (
                  <div
                    key={ev.id}
                    className="flex flex-col items-start justify-between gap-4 p-4 text-sm sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 rounded-full bg-surface-strong p-2">
                        {getHistoryEventIcon(ev.eventType)}
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">{ev.actionLabel}</span>
                          <span className="meta-text">·</span>
                          <span className="meta-text tabular-nums">
                            {evDate.toLocaleDateString('pt-BR')} às{' '}
                            {evDate.toLocaleTimeString('pt-BR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        {/* Detalhes da Vaga e Programa */}
                        <div className="text-sm text-ink">
                          <span className="font-medium">{ev.slot.programTitle}</span>
                          {' — '}
                          <span>{ev.slot.departmentName}</span>
                          {ev.slot.functionName && (
                            <span className="text-ink-muted"> ({ev.slot.functionName})</span>
                          )}
                          {' · '}
                          <span className="text-ink-muted">
                            {slotDate.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
                          </span>
                        </div>

                        {/* Voluntário & Substituto */}
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
                          <span className="badge-soft">
                            Voluntário: <strong className="font-medium">{ev.volunteer.name}</strong>
                          </span>

                          {ev.substitute && (
                            <span className="badge-soft bg-warning-soft text-warning-ink">
                              Substituto: <strong className="font-medium">{ev.substitute.name}</strong>
                            </span>
                          )}

                          <span className="meta-text">
                            Ação realizada por:{' '}
                            <span className="font-medium text-ink">{ev.actor.name}</span>
                          </span>
                        </div>

                        {/* Motivo ou parecer se houver */}
                        {ev.details.reason && (
                          <div className="mt-1 inline-block rounded-control bg-danger-soft px-3 py-1 text-sm text-danger-ink">
                            Motivo informado: &quot;{ev.details.reason}&quot;
                          </div>
                        )}
                        {ev.details.notes && (
                          <div className="meta-text block">
                            Observações do gestor: {ev.details.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Paginação da Linha do Tempo */}
          {history.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line p-4">
              <button
                type="button"
                onClick={() =>
                  fetchHistory(
                    selectedDeptId,
                    periodDays,
                    historyEventType,
                    history.pagination.page - 1
                  )
                }
                disabled={history.pagination.page <= 1 || loading}
                className="btn btn-secondary btn-sm"
              >
                Anterior
              </button>
              <span className="meta-text tabular-nums">
                Página {history.pagination.page} de {history.pagination.totalPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  fetchHistory(
                    selectedDeptId,
                    periodDays,
                    historyEventType,
                    history.pagination.page + 1
                  )
                }
                disabled={!history.pagination.hasMore || loading}
                className="btn btn-secondary btn-sm"
              >
                Próxima
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

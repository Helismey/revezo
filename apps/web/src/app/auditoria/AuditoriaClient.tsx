'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  DownloadSimple,
  Funnel,
  CheckCircle,
  XCircle,
  Warning,
  Clock,
  ArrowsClockwise,
  Info,
} from '@/components/Icons';
import { AlertBanner } from '@/components/AlertBanner';
import { Modal } from '@/components/Modal';

export interface AuditItem {
  id: string;
  churchId?: string | null;
  churchName?: string | null;
  actorId?: string | null;
  actor?: { id: string; name: string; email: string } | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  targetUser?: { id: string; name: string; email: string } | null;
  result: 'SUCCESS' | 'DENIED' | 'FAILED' | string;
  ip?: string | null;
  meta?: any;
  createdAt: string | Date;
}

export interface AuditoriaClientProps {
  initialItems: AuditItem[];
  initialPagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export default function AuditoriaClient({
  initialItems,
  initialPagination,
}: AuditoriaClientProps) {
  const [items, setItems] = useState<AuditItem[]>(initialItems);
  const [pagination, setPagination] = useState(initialPagination);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Filtros
  const [searchUser, setSearchUser] = useState('');
  const [actionCategory, setActionCategory] = useState('ALL');
  const [resultFilter, setResultFilter] = useState('ALL');
  const [periodOption, setPeriodOption] = useState<'24h' | '7d' | '30d' | '90d' | 'all'>('30d');

  // Modal de Detalhes
  const [selectedLog, setSelectedLog] = useState<AuditItem | null>(null);

  function calculateDates(period: '24h' | '7d' | '30d' | '90d' | 'all') {
    if (period === 'all') return { from: undefined, to: undefined };
    const now = new Date();
    const hours =
      period === '24h' ? 24 : period === '7d' ? 7 * 24 : period === '30d' ? 30 * 24 : 90 * 24;
    const from = new Date(Date.now() - hours * 60 * 60 * 1000);
    return {
      from: from.toISOString(),
      to: now.toISOString(),
    };
  }

  function getActionPrefix(cat: string): string | undefined {
    switch (cat) {
      case 'AUTH':
        return 'LOGIN_';
      case 'PASSWORD':
        return 'PASSWORD_';
      case 'ASSIGNMENT':
        return 'ASSIGNMENT_';
      case 'SWAP':
        return 'SWAP_';
      case 'MEMBER':
        return 'MEMBER_';
      case 'LGPD':
        return 'LGPD';
      case 'EXPORT':
        return 'DATA_EXPORTED';
      default:
        return undefined;
    }
  }

  async function fetchLogs(page = 1) {
    setLoading(true);
    setError(null);
    try {
      const { from, to } = calculateDates(periodOption);
      const actionPrefix = getActionPrefix(actionCategory);

      const params = new URLSearchParams({
        page: page.toString(),
        limit: '50',
        ...(searchUser.trim() ? { searchUser: searchUser.trim() } : {}),
        ...(actionPrefix ? { action: actionPrefix } : {}),
        ...(resultFilter !== 'ALL' ? { result: resultFilter } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });

      const res = await fetch(`/api/auditoria?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setItems(data.items);
        setPagination(data.pagination);
      } else {
        setError(data.error || 'Falha ao buscar logs de auditoria');
      }
    } catch {
      setError('Erro de conexão ao consultar trilha de auditoria');
    } finally {
      setLoading(false);
    }
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    fetchLogs(1);
  }

  function handleExportCsv() {
    const { from, to } = calculateDates(periodOption);
    const actionPrefix = getActionPrefix(actionCategory);

    const params = new URLSearchParams({
      format: 'csv',
      ...(searchUser.trim() ? { searchUser: searchUser.trim() } : {}),
      ...(actionPrefix ? { action: actionPrefix } : {}),
      ...(resultFilter !== 'ALL' ? { result: resultFilter } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });

    window.open(`/api/auditoria?${params.toString()}`, '_blank');
    setExportNotice(
      'Exportação de dados iniciada. Esta ação foi registrada permanentemente na trilha de auditoria (Regra 19).'
    );
    setTimeout(() => setExportNotice(null), 8000);
  }

  // Rótulo da ação: selo neutro, o texto da ação já identifica o evento
  function getActionBadge(action: string) {
    return <span className="badge-soft">{action}</span>;
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-strong text-ink">
              <ShieldCheck size={24} />
            </span>
            <h1 className="page-title">Trilha de Auditoria</h1>
          </div>
          <p className="meta-text mt-2">
            Registro imutável (somente-inserção) de eventos de segurança, autenticação e alterações no sistema.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="btn btn-secondary self-start sm:self-auto"
        >
          <DownloadSimple size={18} className="flex-shrink-0" />
          Exportar Auditoria (CSV)
        </button>
      </div>

      {exportNotice && <AlertBanner type="sucesso" message={exportNotice} />}
      {error && <AlertBanner type="erro" message={error} />}

      {/* Painel de filtros */}
      <form onSubmit={handleFilterSubmit} className="card space-y-4 p-4 sm:p-6">
        <h2 className="section-title flex items-center gap-2 border-b border-line-soft pb-3">
          <Funnel size={18} /> Filtros de Auditoria
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Busca por usuário */}
          <div>
            <label htmlFor="audit-usuario" className="field-label">
              Usuário (Ator ou Alvo)
            </label>
            <input
              id="audit-usuario"
              type="text"
              placeholder="Nome ou e-mail..."
              value={searchUser}
              onChange={(e) => setSearchUser(e.target.value)}
              className="input"
            />
          </div>

          {/* Categoria de ação */}
          <div>
            <label htmlFor="audit-categoria" className="field-label">
              Categoria da Ação
            </label>
            <select
              id="audit-categoria"
              value={actionCategory}
              onChange={(e) => setActionCategory(e.target.value)}
              className="input"
            >
              <option value="ALL">Todas as Ações</option>
              <option value="AUTH">Login e Sessão</option>
              <option value="PASSWORD">Recuperação de Senha</option>
              <option value="ASSIGNMENT">Escalas e Presenças</option>
              <option value="SWAP">Trocas e Substituições</option>
              <option value="MEMBER">Gestão de Membros</option>
              <option value="EXPORT">Exportação de Dados</option>
              <option value="LGPD">Privacidade e LGPD</option>
            </select>
          </div>

          {/* Resultado */}
          <div>
            <label htmlFor="audit-resultado" className="field-label">
              Resultado
            </label>
            <select
              id="audit-resultado"
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
              className="input"
            >
              <option value="ALL">Todos os Resultados</option>
              <option value="SUCCESS">Sucesso (SUCCESS)</option>
              <option value="DENIED">Negado (DENIED)</option>
              <option value="FAILED">Falha (FAILED)</option>
            </select>
          </div>

          {/* Período */}
          <div>
            <label htmlFor="audit-periodo" className="field-label">
              Período
            </label>
            <select
              id="audit-periodo"
              value={periodOption}
              onChange={(e) => setPeriodOption(e.target.value as any)}
              className="input"
            >
              <option value="24h">Últimas 24 horas</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="90d">Últimos 90 dias</option>
              <option value="all">Todo o Histórico</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button type="submit" disabled={loading} className="btn btn-primary">
            <ArrowsClockwise size={16} className={loading ? 'animate-spin' : ''} />
            Aplicar Filtros
          </button>
        </div>
      </form>

      {/* Tabela de eventos */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line-soft p-4 sm:px-6">
          <div className="flex items-center gap-2">
            <h2 className="section-title">Registros de Auditoria</h2>
            <span className="badge-soft tabular-nums">Total: {pagination.totalCount}</span>
          </div>
          <span className="meta-text tabular-nums">
            Página {pagination.page} de {Math.max(1, pagination.totalPages)}
          </span>
        </div>

        {loading ? (
          <div className="meta-text py-16 text-center">Carregando auditoria...</div>
        ) : items.length === 0 ? (
          <div className="meta-text py-16 text-center">
            Nenhum evento registrado com os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-sm text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Data e Hora</th>
                  <th scope="col" className="px-4 py-3 font-medium">Ação</th>
                  <th scope="col" className="px-4 py-3 font-medium">Ator</th>
                  <th scope="col" className="px-4 py-3 font-medium">Alvo</th>
                  <th scope="col" className="px-4 py-3 text-center font-medium">Resultado</th>
                  <th scope="col" className="px-4 py-3 font-medium">IP</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {items.map((log) => {
                  const date = new Date(log.createdAt);
                  return (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-sm tabular-nums text-ink-muted">
                        <div>{date.toLocaleDateString('pt-BR')}</div>
                        <div>{date.toLocaleTimeString('pt-BR')}</div>
                      </td>
                      <td className="px-4 py-3">{getActionBadge(log.action)}</td>
                      <td className="px-4 py-3">
                        {log.actor ? (
                          <div>
                            <div className="text-sm font-medium text-ink">{log.actor.name}</div>
                            <div className="meta-text">{log.actor.email}</div>
                          </div>
                        ) : (
                          <span className="meta-text">Sistema (Automático)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-ink-muted">
                        {log.targetType ? (
                          <div>
                            <span className="font-medium text-ink">{log.targetType}</span>
                            {log.targetUser ? (
                              <div className="meta-text">{log.targetUser.name}</div>
                            ) : log.targetId ? (
                              <div className="meta-text max-w-[120px] truncate">{log.targetId}</div>
                            ) : null}
                          </div>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="badge-soft">
                          {log.result === 'SUCCESS' ? (
                            <CheckCircle size={12} weight="bold" />
                          ) : log.result === 'DENIED' ? (
                            <Warning size={12} weight="bold" />
                          ) : (
                            <XCircle size={12} weight="bold" />
                          )}
                          {log.result}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm tabular-nums text-ink-muted">
                        {log.ip || '-'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="btn btn-secondary btn-sm"
                        >
                          <Info size={14} /> Metadados
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginação */}
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-line-soft p-4">
            <button
              type="button"
              onClick={() => fetchLogs(pagination.page - 1)}
              disabled={pagination.page <= 1 || loading}
              className="btn btn-secondary btn-sm"
            >
              Anterior
            </button>
            <span className="meta-text tabular-nums">
              Página {pagination.page} de {pagination.totalPages}
            </span>
            <button
              type="button"
              onClick={() => fetchLogs(pagination.page + 1)}
              disabled={!pagination.hasMore || loading}
              className="btn btn-secondary btn-sm"
            >
              Próxima
            </button>
          </div>
        )}
      </div>

      {/* Modal de inspeção de metadados sanitizados */}
      <Modal
        isOpen={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        title="Metadados do Evento de Auditoria"
      >
        {selectedLog && (
          <>
            <div className="panel-soft grid grid-cols-2 gap-3 p-4 text-sm">
              <div>
                <span className="meta-text block">Ação</span>
                <span className="break-words font-medium text-ink">{selectedLog.action}</span>
              </div>
              <div>
                <span className="meta-text block">Data/Hora</span>
                <span className="tabular-nums text-ink">
                  {new Date(selectedLog.createdAt).toLocaleString('pt-BR')}
                </span>
              </div>
              <div>
                <span className="meta-text block">Ator</span>
                <span className="text-ink">
                  {selectedLog.actor ? `${selectedLog.actor.name} (${selectedLog.actor.email})` : 'Sistema'}
                </span>
              </div>
              <div>
                <span className="meta-text block">IP de Origem</span>
                <span className="tabular-nums text-ink">{selectedLog.ip || 'Não registrado'}</span>
              </div>
            </div>

            <div>
              <span className="field-label">
                Metadados JSON (Higienizados conforme LGPD / Regra 19)
              </span>
              <pre className="panel-soft max-h-60 overflow-auto p-3 font-mono text-xs text-ink">
                {selectedLog.meta
                  ? JSON.stringify(selectedLog.meta, null, 2)
                  : '// Nenhum metadado adicional registrado'}
              </pre>
            </div>

            <div className="meta-text flex items-center gap-1.5">
              <Clock size={14} className="flex-shrink-0" />
              Este registro é imutável e retido para conformidade técnica e LGPD.
            </div>

            <div className="flex justify-end border-t border-line pt-4">
              <button type="button" onClick={() => setSelectedLog(null)} className="btn btn-secondary btn-sm">
                Fechar
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

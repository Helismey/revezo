'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AlertBanner } from '@/components/AlertBanner';
import { Modal, useConfirm } from '@/components/Modal';
import { ScrollTabs } from '@/components/ScrollTabs';
import {
  UsersThree,
  CalendarCheck,
  Check,
  PencilSimple,
  Trash,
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

interface AprovacoesClientProps {
  pendingUsers: PendingUser[];
  departments: DepartmentWithFunctions[];
  pendingSchedules?: PendingScheduleAssignment[];
  activeVolunteers?: ActiveVolunteerOption[];
  initialTab?: 'users' | 'schedules';
}

export function AprovacoesClient({
  pendingUsers,
  departments,
  pendingSchedules = [],
  activeVolunteers = [],
  initialTab = 'users',
}: AprovacoesClientProps) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [activeTab, setActiveTab] = useState<'users' | 'schedules'>(initialTab);

  // Estados da aba de usuários
  const [selectedUser, setSelectedUser] = useState<PendingUser | null>(null);
  const [targetDeptId, setTargetDeptId] = useState<string>(departments[0]?.id || '');
  const [selectedFunctionIds, setSelectedFunctionIds] = useState<string[]>([]);

  // Estados da aba de escalas pendentes
  const [selectedScheduleDeptId, setSelectedScheduleDeptId] = useState<string>('');
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<Set<string>>(new Set());
  const [adjustingAssignment, setAdjustingAssignment] = useState<PendingScheduleAssignment | null>(null);
  const [newVolunteerId, setNewVolunteerId] = useState<string>('');

  const [message, setMessage] = useState<{ type: 'sucesso' | 'erro'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const activeDept = departments.find((d) => d.id === targetDeptId);

  // Filtro de escalas por departamento
  const filteredSchedules = useMemo(() => {
    if (!selectedScheduleDeptId) return pendingSchedules;
    return pendingSchedules.filter((s) => s.departmentId === selectedScheduleDeptId);
  }, [pendingSchedules, selectedScheduleDeptId]);

  // Departamentos disponíveis nas escalas pendentes
  const scheduleDepartments = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of pendingSchedules) {
      map.set(s.departmentId, s.departmentName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [pendingSchedules]);

  // Voluntários elegíveis para troca no modal de ajuste (pertencem ao departamento do slot)
  const eligibleVolunteersForAdjustment = useMemo(() => {
    if (!adjustingAssignment) return [];
    return activeVolunteers.filter((v) =>
      v.departmentIds.includes(adjustingAssignment.departmentId)
    );
  }, [adjustingAssignment, activeVolunteers]);

  const handleFunctionToggle = (funcId: string) => {
    setSelectedFunctionIds((prev) =>
      prev.includes(funcId) ? prev.filter((id) => id !== funcId) : [...prev, funcId]
    );
  };

  // ---- Ações de Cadastro de Voluntário ----

  const handleApproveUser = async () => {
    if (!selectedUser || !targetDeptId) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/aprovacoes/aprovar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUser.id,
          departmentId: targetDeptId,
          functionIds: selectedFunctionIds,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao aprovar cadastro.' });
        return;
      }

      setMessage({ type: 'sucesso', text: `Cadastro de ${selectedUser.name} aprovado com sucesso.` });
      setSelectedUser(null);
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Erro de comunicação ao aprovar cadastro.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRejectUser = async (userId: string, name: string) => {
    const ok = await confirm({
      title: 'Rejeitar cadastro',
      description: `Deseja realmente rejeitar o cadastro de ${name}?`,
      confirmLabel: 'Rejeitar',
    });
    if (!ok) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/aprovacoes/rejeitar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao rejeitar cadastro.' });
        return;
      }

      setMessage({ type: 'sucesso', text: `Cadastro de ${name} rejeitado.` });
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Erro ao rejeitar cadastro.' });
    } finally {
      setLoading(false);
    }
  };

  // ---- Ações de Escalas Pendentes de Aprovação ----

  const handleToggleSelectSchedule = (id: string) => {
    setSelectedScheduleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAllSchedules = () => {
    if (selectedScheduleIds.size === filteredSchedules.length) {
      setSelectedScheduleIds(new Set());
    } else {
      setSelectedScheduleIds(new Set(filteredSchedules.map((s) => s.id)));
    }
  };

  const handleApproveSchedules = async (assignmentIds: string[]) => {
    if (assignmentIds.length === 0) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/escalas/aprovar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentIds }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao aprovar escalas.' });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: data.message || `${assignmentIds.length} escala(s) aprovada(s) com sucesso.`,
      });
      setSelectedScheduleIds(new Set());
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Falha de comunicação ao aprovar escalas.' });
    } finally {
      setLoading(false);
    }
  };

  const handleAdjustAndApproveSchedule = async () => {
    if (!adjustingAssignment || !newVolunteerId) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/escalas/aprovar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: adjustingAssignment.id,
          newUserId: newVolunteerId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao ajustar escala.' });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: 'Voluntário substituído e escala aprovada com sucesso.',
      });
      setAdjustingAssignment(null);
      setNewVolunteerId('');
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Erro ao comunicar ajuste da escala.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRejectSchedules = async (assignmentIds: string[]) => {
    const ok = await confirm({
      title: 'Rejeitar escalas',
      description: `Deseja rejeitar e remover ${assignmentIds.length} escala(s) preliminar(es)?`,
      confirmLabel: 'Rejeitar e remover',
    });
    if (!ok) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/escalas/aprovar', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentIds,
          reason: 'Rejeitado pelo líder do departamento',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao rejeitar escalas.' });
        return;
      }

      setMessage({
        type: 'sucesso',
        text: data.message || 'Escala(s) rejeitada(s) e vagas reabertas.',
      });
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Erro ao rejeitar escalas.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {message && <AlertBanner type={message.type} message={message.text} />}
      {confirmDialog}

      {/* Navegação entre abas: novos voluntários vs escalas pendentes */}
      <ScrollTabs ariaLabel="Seções de aprovações">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          onClick={() => setActiveTab('users')}
          className={`tab whitespace-nowrap ${activeTab === 'users' ? 'border-ink text-ink' : ''}`}
        >
          <UsersThree size={18} weight={activeTab === 'users' ? 'fill' : 'regular'} />
          <span>Novos Cadastros</span>
          <span className="badge-soft tabular-nums">{pendingUsers.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'schedules'}
          onClick={() => setActiveTab('schedules')}
          className={`tab whitespace-nowrap ${activeTab === 'schedules' ? 'border-ink text-ink' : ''}`}
        >
          <CalendarCheck size={18} weight={activeTab === 'schedules' ? 'fill' : 'regular'} />
          <span>Escalas Aguardando Aprovação</span>
          <span className="badge-soft tabular-nums">{pendingSchedules.length}</span>
        </button>
      </ScrollTabs>

      {/* ABA 1: NOVOS CADASTROS */}
      {activeTab === 'users' && (
        <>
          {pendingUsers.length === 0 ? (
            <div className="card p-8 text-center">
              <p className="meta-text">Não há cadastros pendentes de aprovação no momento.</p>
            </div>
          ) : (
            <div className="card divide-y divide-line-soft overflow-hidden">
              {pendingUsers.map((user) => (
                <div
                  key={user.id}
                  className="flex flex-col justify-between gap-4 p-4 sm:p-6 md:flex-row md:items-center"
                >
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
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUser(user);
                        setTargetDeptId(departments[0]?.id || '');
                        setSelectedFunctionIds([]);
                      }}
                      className="btn btn-primary btn-sm"
                    >
                      <Check size={16} weight="bold" /> Vincular & Aprovar
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleRejectUser(user.id, user.name)}
                      className="btn btn-secondary btn-sm text-danger-ink"
                    >
                      <Trash size={16} /> Rejeitar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Modal de Aprovação de Usuário */}
          <Modal
            isOpen={!!selectedUser}
            onClose={() => setSelectedUser(null)}
            title="Aprovar Voluntário"
            maxWidthClass="max-w-md"
          >
            {selectedUser && (
              <>
                <p className="meta-text">
                  Defina o departamento e as funções iniciais de <strong className="font-semibold text-ink">{selectedUser.name}</strong>.
                </p>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="aprovar-departamento" className="field-label">
                      Departamento Inicial *
                    </label>
                    <select
                      id="aprovar-departamento"
                      value={targetDeptId}
                      onChange={(e) => {
                        setTargetDeptId(e.target.value);
                        setSelectedFunctionIds([]);
                      }}
                      className="input"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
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
                            onClick={() => handleFunctionToggle(f.id)}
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

                  <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
                    <button type="button" onClick={() => setSelectedUser(null)} className="btn btn-secondary btn-sm">
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={loading || !targetDeptId}
                      onClick={handleApproveUser}
                      className="btn btn-primary btn-sm"
                    >
                      {loading ? 'Aprovando...' : 'Confirmar Aprovação'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </Modal>
        </>
      )}

      {/* ABA 2: ESCALAS PENDENTES DE APROVAÇÃO */}
      {activeTab === 'schedules' && (
        <div className="space-y-4">
          {/* Barra de filtro e ações em lote */}
          <div className="card flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <label htmlFor="dept-filter" className="meta-text shrink-0 font-medium">
                Departamento:
              </label>
              <select
                id="dept-filter"
                value={selectedScheduleDeptId}
                onChange={(e) => setSelectedScheduleDeptId(e.target.value)}
                className="input"
              >
                <option value="">Todos ({pendingSchedules.length})</option>
                {scheduleDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredSchedules.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={handleToggleSelectAllSchedules} className="btn btn-secondary btn-sm">
                  {selectedScheduleIds.size === filteredSchedules.length ? 'Desmarcar Todas' : 'Selecionar Todas'}
                </button>

                {selectedScheduleIds.size > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleApproveSchedules(Array.from(selectedScheduleIds))}
                    className="btn btn-primary btn-sm"
                  >
                    <Check size={16} weight="bold" />
                    <span>Aprovar Selecionadas ({selectedScheduleIds.size})</span>
                  </button>
                )}
              </div>
            )}
          </div>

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
                const startsAt = new Date(asg.startsAt);
                const endsAt = new Date(asg.endsAt);

                return (
                  <div
                    key={asg.id}
                    className={`flex flex-col justify-between gap-4 p-4 transition-colors sm:p-6 md:flex-row md:items-center ${
                      isSelected ? 'bg-surface-soft' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <label className="-ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectSchedule(asg.id)}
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
                          Culto: <strong className="font-medium text-ink">{asg.programTitle}</strong> • {startsAt.toLocaleDateString('pt-BR', {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                          })}{' '}
                          às <span className="tabular-nums">{startsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span> até <span className="tabular-nums">{endsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                        </p>

                        <p className="meta-text">
                          {asg.userEmail} {asg.userPhone ? `• ${asg.userPhone}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleApproveSchedules([asg.id])}
                        className="btn btn-primary btn-sm"
                      >
                        <Check size={16} weight="bold" /> Aprovar
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          setAdjustingAssignment(asg);
                          setNewVolunteerId('');
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        <PencilSimple size={16} /> Ajustar Voluntário
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleRejectSchedules([asg.id])}
                        className="btn btn-secondary btn-sm text-danger-ink"
                      >
                        <Trash size={16} /> Rejeitar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Modal de Ajuste de Voluntário */}
          <Modal
            isOpen={!!adjustingAssignment}
            onClose={() => {
              setAdjustingAssignment(null);
              setNewVolunteerId('');
            }}
            title="Ajustar Escala Preliminar"
            maxWidthClass="max-w-md"
          >
            {adjustingAssignment && (
              <>
                <p className="meta-text">
                  Substitua o voluntário sugerido (<strong className="font-semibold text-ink">{adjustingAssignment.userName}</strong>) para a vaga de <strong className="font-semibold text-ink">{adjustingAssignment.functionName || adjustingAssignment.slotTitle}</strong> no culto <em>{adjustingAssignment.programTitle}</em>.
                </p>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="ajustar-voluntario" className="field-label">
                      Selecione o Novo Voluntário do Departamento *
                    </label>
                    <select
                      id="ajustar-voluntario"
                      value={newVolunteerId}
                      onChange={(e) => setNewVolunteerId(e.target.value)}
                      className="input"
                    >
                      <option value="">Selecione um voluntário...</option>
                      {eligibleVolunteersForAdjustment.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustingAssignment(null);
                        setNewVolunteerId('');
                      }}
                      className="btn btn-secondary btn-sm"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={loading || !newVolunteerId}
                      onClick={handleAdjustAndApproveSchedule}
                      className="btn btn-primary btn-sm"
                    >
                      <Check size={16} weight="bold" />
                      {loading ? 'Salvando...' : 'Salvar & Aprovar Escala'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </Modal>
        </div>
      )}
    </div>
  );
}

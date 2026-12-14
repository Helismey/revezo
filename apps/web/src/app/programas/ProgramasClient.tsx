'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ScopedFeedback, FieldError, scopes, useScopedFeedback } from '@/components/feedback';
import { ScrollTabs } from '@/components/ScrollTabs';
import { useDialogBehavior } from '@/components/useDialogBehavior';
import { apiFailure, messageFromError } from '@/lib/api-error';
import { CalendarMonthView, CalendarEventItem } from '@/components/CalendarMonthView';
import {
  ListBullets,
  Calendar,
  Plus,
  X,
  ArrowsClockwise,
  Crown,
  Cross,
  Church,
  ChartBar,
  Trash,
  ShieldCheck,
} from '@/components/Icons';
import { ESCALAS_ABA_MONTAGEM_URL, escalasDoProgramaUrl } from '@/lib/escalas-url';
import { generateRecurrenceDates, getLocalDateString, parseSaoPauloDateTimeToUtc } from '@revezo/domain';

export interface DepartmentOption {
  id: string;
  name: string;
  functions: { id: string; name: string }[];
}

export interface ProgramSlotData {
  title: string;
  departmentId: string;
  functionId?: string;
  startsAtTime: string; // HH:mm
  endsAtTime: string;   // HH:mm
  requiredCount: number;
}

export interface ProgramListItem {
  id: string;
  title: string;
  date: string;
  departments: { id: string; name: string }[];
  slotsCount: number;
  createdByRole?: string | null;
  isCreatedBySuperior?: boolean;
  /** Calculado no servidor (can('assignment:create') por departamento): mostra "Montar escala". */
  canBuildSchedule?: boolean;
}

interface ProgramasClientProps {
  programs: ProgramListItem[];
  departments: DepartmentOption[];
  canManage: boolean;
  /** Pode montar escala em algum programa (admin, pastor, ancião ou gestor de departamento). */
  canBuildSchedule?: boolean;
  activeChurchId?: string;
  churchName?: string;
}

const WEEKDAY_OPTIONS = [
  { day: 0, label: 'Domingo' },
  { day: 1, label: 'Segunda-feira' },
  { day: 2, label: 'Terça-feira' },
  { day: 3, label: 'Quarta-feira' },
  { day: 4, label: 'Quinta-feira' },
  { day: 5, label: 'Sexta-feira' },
  { day: 6, label: 'Sábado' },
];

export function ProgramasClient({
  programs,
  departments,
  canManage,
  canBuildSchedule = false,
  activeChurchId,
  churchName,
}: ProgramasClientProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalTab, setCreateModalTab] = useState<'single' | 'recurrent'>('single');
  const [selectedCalendarDeptId, setSelectedCalendarDeptId] = useState('');

  const [cloningProgramId, setCloningProgramId] = useState<string | null>(null);
  const [cloneDate, setCloneDate] = useState('');
  const fb = useScopedFeedback();
  const createDialogRef = useDialogBehavior(showCreateModal, () => closeCreateModal());
  const SINGLE_SCOPE = scopes.modal('programa-unico');
  const RECURRENT_SCOPE = scopes.modal('programa-recorrente');

  const closeCreateModal = () => {
    fb.clearPrefix('modal:programa');
    setShowCreateModal(false);
  };
  const [loading, setLoading] = useState(false);
  // Atalho para montar a escala logo depois de criar/clonar (só quando o usuário pode montar escala).
  const [montarEscalaHref, setMontarEscalaHref] = useState<string | null>(null);

  // Estado do formulário de programa único
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);
  const [slots, setSlots] = useState<ProgramSlotData[]>([
    {
      title: 'Louvor e Adoração',
      departmentId: departments[0]?.id || '',
      functionId: '',
      startsAtTime: '09:00',
      endsAtTime: '10:30',
      requiredCount: 1,
    },
  ]);

  // Estado do formulário de programação recorrente / em massa
  const [recurrentTitle, setRecurrentTitle] = useState('');
  const [recurrenceMode, setRecurrenceMode] = useState<'WEEKLY_DAYS' | 'DAILY_RANGE'>('WEEKLY_DAYS');
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([6]); // Padrão Sábado (6)
  const [recurrentStartDate, setRecurrentStartDate] = useState('');
  const [recurrentEndDate, setRecurrentEndDate] = useState('');
  const [recurrentTime, setRecurrentTime] = useState('09:00');
  const [recurrentDeptIds, setRecurrentDeptIds] = useState<string[]>([]);
  const [recurrentSlots, setRecurrentSlots] = useState<ProgramSlotData[]>([
    {
      title: 'Louvor e Ministração',
      departmentId: departments[0]?.id || '',
      functionId: '',
      startsAtTime: '09:00',
      endsAtTime: '10:30',
      requiredCount: 1,
    },
  ]);

  // Cálculo em tempo real da prévia de ocorrências
  const recurrencePreviewDates = useMemo(() => {
    if (!recurrentStartDate || !recurrentEndDate) return [];
    try {
      return generateRecurrenceDates({
        mode: recurrenceMode,
        startDate: recurrentStartDate,
        endDate: recurrentEndDate,
        weekdays: recurrenceMode === 'WEEKLY_DAYS' ? selectedWeekdays : undefined,
        maxOccurrences: 100,
      });
    } catch {
      return [];
    }
  }, [recurrenceMode, recurrentStartDate, recurrentEndDate, selectedWeekdays]);

  // Transforma os programas para eventos no calendário
  const calendarEvents = useMemo<CalendarEventItem[]>(() => {
    const list: CalendarEventItem[] = [];
    for (const prog of programs) {
      if (prog.departments.length > 0) {
        for (const dept of prog.departments) {
          list.push({
            id: `${prog.id}-${dept.id}`,
            title: prog.title,
            date: prog.date,
            departmentName: dept.name,
            departmentId: dept.id,
            subtitle: `${prog.slotsCount} vaga(s) planejada(s) neste programa`,
            meta: prog,
          });
        }
      } else {
        list.push({
          id: prog.id,
          title: prog.title,
          date: prog.date,
          subtitle: `${prog.slotsCount} vaga(s) planejada(s)`,
          meta: prog,
        });
      }
    }
    return list;
  }, [programs]);

  const handleDeptToggle = (deptId: string) => {
    setSelectedDeptIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const handleRecurrentDeptToggle = (deptId: string) => {
    setRecurrentDeptIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const handleWeekdayToggle = (day: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleAddSlot = () => {
    setSlots((prev) => [
      ...prev,
      {
        title: '',
        departmentId: selectedDeptIds[0] || departments[0]?.id || '',
        functionId: '',
        startsAtTime: '09:00',
        endsAtTime: '10:30',
        requiredCount: 1,
      },
    ]);
  };

  const handleRemoveSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSlotChange = (index: number, field: keyof ProgramSlotData, val: any) => {
    setSlots((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index]!, [field]: val };
      return copy;
    });
  };

  const handleAddRecurrentSlot = () => {
    setRecurrentSlots((prev) => [
      ...prev,
      {
        title: '',
        departmentId: recurrentDeptIds[0] || departments[0]?.id || '',
        functionId: '',
        startsAtTime: '09:00',
        endsAtTime: '10:30',
        requiredCount: 1,
      },
    ]);
  };

  const handleRemoveRecurrentSlot = (index: number) => {
    setRecurrentSlots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRecurrentSlotChange = (index: number, field: keyof ProgramSlotData, val: any) => {
    setRecurrentSlots((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index]!, [field]: val };
      return copy;
    });
  };

  const handleCreateProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(SINGLE_SCOPE);
    setMontarEscalaHref(null);
    if (selectedDeptIds.length === 0) {
      fb.error(SINGLE_SCOPE, 'Selecione pelo menos um departamento para o programa.');
      return;
    }

    setLoading(true);

    try {
      const formattedSlots = slots.map((s) => {
        const startsAt = parseSaoPauloDateTimeToUtc(date, s.startsAtTime);
        const endsAt = parseSaoPauloDateTimeToUtc(date, s.endsAtTime);
        return {
          title: s.title,
          departmentId: s.departmentId,
          functionId: s.functionId || null,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          requiredCount: Number(s.requiredCount),
        };
      });

      const res = await fetch('/api/programas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          date: parseSaoPauloDateTimeToUtc(date, slots[0]?.startsAtTime || '09:00').toISOString(),
          departmentIds: selectedDeptIds,
          slots: formattedSlots,
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw apiFailure(res, json, 'Não foi possível criar o programa.');
      }

      closeCreateModal();
      fb.success(scopes.page, 'Programa criado com sucesso.');
      setMontarEscalaHref(json.programId ? escalasDoProgramaUrl(json.programId) : null);
      router.refresh();
    } catch (err: unknown) {
      fb.error(SINGLE_SCOPE, messageFromError(err, 'Erro de conexão ao criar o programa. Verifique sua internet e tente de novo.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRecurrentPrograms = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(RECURRENT_SCOPE);
    setMontarEscalaHref(null);
    if (recurrentDeptIds.length === 0) {
      fb.error(RECURRENT_SCOPE, 'Selecione pelo menos um departamento envolvido na recorrência.');
      return;
    }

    if (recurrencePreviewDates.length === 0) {
      fb.error(RECURRENT_SCOPE, 'Nenhuma data válida encontrada no período para a recorrência configurada.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/programas/recorrentes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: recurrentTitle,
          departmentIds: recurrentDeptIds,
          time: recurrentTime,
          recurrence: {
            mode: recurrenceMode,
            startDate: recurrentStartDate,
            endDate: recurrentEndDate,
            weekdays: recurrenceMode === 'WEEKLY_DAYS' ? selectedWeekdays : undefined,
          },
          slots: recurrentSlots.map((s) => ({
            title: s.title,
            departmentId: s.departmentId,
            functionId: s.functionId || null,
            startTime: s.startsAtTime,
            endTime: s.endsAtTime,
            requiredCount: Number(s.requiredCount),
          })),
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw apiFailure(res, json, 'Não foi possível criar os programas recorrentes.');
      }

      closeCreateModal();
      fb.success(scopes.page, json.message || `${json.count} programas recorrentes criados com sucesso.`);
      // A API não devolve os IDs; /escalas abre na Montagem, no próximo programa futuro.
      setMontarEscalaHref(ESCALAS_ABA_MONTAGEM_URL);
      router.refresh();
    } catch (err: unknown) {
      fb.error(RECURRENT_SCOPE, messageFromError(err, 'Erro de conexão ao criar os programas recorrentes. Verifique sua internet e tente de novo.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCloneProgram = async (programId: string) => {
    const itemScope = scopes.item(programId);
    fb.clearTree(itemScope);
    setMontarEscalaHref(null);
    if (!cloneDate) {
      fb.error(scopes.field('data-clone', itemScope), 'Informe a data de destino para clonar o programa.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/programas/clonar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          programId,
          targetDate: cloneDate,
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw apiFailure(res, json, 'Não foi possível clonar o programa.');
      }

      fb.success(scopes.page, 'Programa clonado com sucesso para a nova data.');
      setMontarEscalaHref(json.programId ? escalasDoProgramaUrl(json.programId) : null);
      setCloningProgramId(null);
      setCloneDate('');
      router.refresh();
    } catch (err: unknown) {
      fb.error(itemScope, messageFromError(err, 'Erro de conexão ao clonar o programa. Verifique sua internet e tente de novo.'), {
        retry: () => void handleCloneProgram(programId),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Programação de Cultos</h1>
          <p className="mt-1 meta-text">
            Planeje os cultos e compromissos da igreja individualmente ou em massa por período.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Alternador de Visão Lista / Calendário */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`btn btn-sm btn-pill ${viewMode === 'list' ? 'btn-secondary' : 'btn-ghost'}`}
            >
              <ListBullets size={16} weight={viewMode === 'list' ? 'fill' : 'regular'} />
              Lista
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`btn btn-sm btn-pill ${viewMode === 'calendar' ? 'btn-secondary' : 'btn-ghost'}`}
            >
              <Calendar size={16} weight={viewMode === 'calendar' ? 'fill' : 'regular'} />
              Calendário
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                fb.clearPrefix('modal:programa');
                setShowCreateModal(true);
                // "Hoje" no fuso de São Paulo (toISOString usaria UTC e viraria o dia às 21h)
                const hoje = getLocalDateString(new Date(), 'America/Sao_Paulo');
                setDate(hoje);
                setRecurrentStartDate(hoje);
              }}
              className="btn btn-primary btn-sm"
            >
              <Plus size={16} weight="bold" /> Novo Compromisso
            </button>
          )}
        </div>
      </div>

      <ScopedFeedback feedback={fb} scope={scopes.page} />
      {canBuildSchedule && montarEscalaHref && fb.get(scopes.page)?.type === 'sucesso' && (
        <div>
          <Link href={montarEscalaHref} className="btn btn-primary btn-sm">
            Montar escala
          </Link>
        </div>
      )}

      {/* Conteúdo Principal: Modo Calendário ou Modo Lista */}
      {viewMode === 'calendar' ? (
        <CalendarMonthView
          events={calendarEvents}
          departments={departments}
          selectedDepartmentId={selectedCalendarDeptId}
          onSelectDepartmentId={setSelectedCalendarDeptId}
          canAddEvent={canManage}
          onAddEventClick={(dateStr) => {
            setDate(dateStr);
            setRecurrentStartDate(dateStr);
            fb.clearPrefix('modal:programa');
            setShowCreateModal(true);
          }}
          emptyStateMessage="Nenhum culto ou compromisso programado para este dia."
        />
      ) : programs.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="meta-text">Nenhum programa agendado. Crie o primeiro para iniciar as escalas.</p>
        </div>
      ) : (
        <div className="card divide-y divide-line overflow-hidden">
          {programs.map((prog) => {
            const progDate = new Date(prog.date);
            const isCloningThis = cloningProgramId === prog.id;

            return (
              <div key={prog.id} className="min-h-[56px] p-4 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-surface-soft transition-colors">
                <div>
                  <div className="flex items-center flex-wrap gap-2">
                    <h3 className="font-medium text-base sm:text-lg text-ink">{prog.title}</h3>
                    {prog.createdByRole && (
                      <span
                        className={`badge-soft ${
                          prog.createdByRole === 'ADMIN_MASTER'
                            ? 'bg-info-soft'
                            : prog.createdByRole === 'PASTOR'
                            ? 'bg-warning-soft text-warning-ink'
                            : ''
                        }`}
                      >
                        {prog.createdByRole === 'ADMIN_MASTER' ? (
                          <>
                            <Crown size={12} weight="fill" className="mr-1 inline" /> Admin Master
                          </>
                        ) : prog.createdByRole === 'PASTOR' ? (
                          <>
                            <Cross size={12} weight="fill" className="mr-1 inline" /> Pastoral
                          </>
                        ) : (
                          <>
                            <Church size={12} weight="fill" className="mr-1 inline" /> Local
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {prog.isCreatedBySuperior && (
                    <p className="badge-soft bg-warning-soft text-warning-ink inline-flex mt-1">
                      <ShieldCheck size={14} className="text-warning-ink" />
                      Definido pela liderança superior (não pode ser alterado por anciãos)
                    </p>
                  )}

                  <p className="mt-0.5 meta-text">
                    {progDate.toLocaleDateString('pt-BR', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'America/Sao_Paulo',
                    })}{' '}
                    • {prog.slotsCount} partes/vagas
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {prog.departments.map((d) => (
                      <span key={d.id} className="badge-soft">
                        {d.name}
                      </span>
                    ))}
                  </div>
                  <ScopedFeedback feedback={fb} scope={scopes.item(prog.id)} className="mt-2" />
                  <FieldError feedback={fb} name="data-clone" parent={scopes.item(prog.id)} />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                {prog.canBuildSchedule && (
                  <Link href={escalasDoProgramaUrl(prog.id)} className="btn btn-primary btn-sm">
                    Montar escala
                  </Link>
                )}
                {canManage && (
                  <div className="flex items-center space-x-2">
                    {isCloningThis ? (
                      <div className="flex items-center space-x-2 p-2 panel-soft">
                        <input
                          type="date"
                          value={cloneDate}
                          onChange={(e) => {
                            setCloneDate(e.target.value);
                            fb.clearTree(scopes.item(prog.id));
                          }}
                          {...fb.fieldProps('data-clone', scopes.item(prog.id))}
                          className="btn btn-secondary btn-sm"
                        />
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleCloneProgram(prog.id)}
                          className="btn btn-primary btn-sm"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            fb.clearTree(scopes.item(prog.id));
                            setCloningProgramId(null);
                          }}
                          className="btn btn-ghost btn-sm"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCloningProgramId(prog.id);
                          setCloneDate('');
                        }}
                        className="btn btn-secondary btn-sm"
                      >
                        <ArrowsClockwise size={14} /> Clonar programa
                      </button>
                    )}
                  </div>
                )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Criação (Único ou Recorrente em Massa) */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          ref={createDialogRef}
          aria-label="Novo Compromisso ou Programa"
          className="scrim"
        >
          <div className="menu-panel max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <h2 className="section-title">Novo Compromisso / Programa</h2>
              <button
                type="button"
                onClick={closeCreateModal}
                className="text-ink-muted hover:text-ink p-2 min-h-touch min-w-touch flex items-center justify-center rounded-control transition-colors"
                aria-label="Fechar modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Abas do Modal: Programa Único vs Recorrente em Massa */}
            <ScrollTabs ariaLabel="Tipo de programa">
              <button
                type="button"
                onClick={() => {
                  fb.clearPrefix('modal:programa');
                  setCreateModalTab('single');
                }}
                role="tab" id="aba-programa-single" aria-selected={createModalTab === 'single'} className="tab flex-1 justify-center"
              >
                <Calendar size={16} weight={createModalTab === 'single' ? 'fill' : 'regular'} />
                Programa Único
              </button>
              <button
                type="button"
                onClick={() => {
                  fb.clearPrefix('modal:programa');
                  setCreateModalTab('recurrent');
                }}
                role="tab" id="aba-programa-recurrent" aria-selected={createModalTab === 'recurrent'} className="tab flex-1 justify-center"
              >
                <ArrowsClockwise size={16} weight={createModalTab === 'recurrent' ? 'bold' : 'regular'} />
                Programação em Massa / Recorrência
              </button>
            </ScrollTabs>

            {/* Formulário: Programa Único */}
            {createModalTab === 'single' ? (
              <form onSubmit={handleCreateProgram} className="space-y-4 flex-1">
                <div>
                  <label className="field-label">
                    Título do Programa *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Culto de Celebração Dominical"
                    className="input"
                  />
                </div>

                <div>
                  <label className="field-label">Data *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="input"
                  />
                </div>

                <div>
                  <label className="field-label">
                    Departamentos Envolvidos *
                  </label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {departments.map((dept) => (
                      <button
                        key={dept.id}
                        type="button"
                        onClick={() => handleDeptToggle(dept.id)}
                        className={`btn btn-sm btn-pill ${selectedDeptIds.includes(dept.id) ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {dept.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Slots / Cronograma */}
                <div className="pt-2 border-t border-line">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-ink-muted">
                      Cronograma e Funções
                    </span>
                    <button
                      type="button"
                      onClick={handleAddSlot}
                      className="text-sm text-ink font-semibold underline underline-offset-2 inline-flex items-center gap-1 min-h-touch"
                    >
                      <Plus size={14} weight="bold" /> Adicionar parte
                    </button>
                  </div>

                  <div className="space-y-3">
                    {slots.map((slot, index) => {
                      const dept = departments.find((d) => d.id === slot.departmentId);

                      return (
                        <div key={index} className="p-3.5 space-y-2 panel-soft">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              placeholder="Título da parte / função"
                              value={slot.title}
                              onChange={(e) => handleSlotChange(index, 'title', e.target.value)}
                              className="btn btn-secondary btn-sm"
                            />
                            <select
                              value={slot.departmentId}
                              onChange={(e) => handleSlotChange(index, 'departmentId', e.target.value)}
                              className="btn btn-secondary btn-sm"
                            >
                              {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <span className="block meta-text">Início</span>
                              <input
                                type="time"
                                required
                                value={slot.startsAtTime}
                                onChange={(e) => handleSlotChange(index, 'startsAtTime', e.target.value)}
                                className="input min-h-[44px] py-2 tabular-nums"
                              />
                            </div>
                            <div>
                              <span className="block meta-text">Término</span>
                              <input
                                type="time"
                                required
                                value={slot.endsAtTime}
                                onChange={(e) => handleSlotChange(index, 'endsAtTime', e.target.value)}
                                className="input min-h-[44px] py-2 tabular-nums"
                              />
                            </div>
                            <div>
                              <span className="block meta-text">Função</span>
                              <select
                                value={slot.functionId || ''}
                                onChange={(e) => handleSlotChange(index, 'functionId', e.target.value)}
                                className="input min-h-[44px] py-2"
                              >
                                <option value="">Qualquer</option>
                                {dept?.functions.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-end justify-between">
                              <div>
                                <span className="block meta-text">Vagas</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={slot.requiredCount}
                                  onChange={(e) => handleSlotChange(index, 'requiredCount', e.target.value)}
                                  className="input min-h-[44px] py-2 w-20 px-2 tabular-nums"
                                />
                              </div>
                              {slots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSlot(index)}
                                  className="btn btn-ghost btn-sm text-danger-ink"
                                >
                                  <Trash size={14} /> Remover
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <ScopedFeedback feedback={fb} scope={SINGLE_SCOPE} />

                <div className="flex items-center justify-end space-x-3 pt-4 border-t border-line">
                  <button
                    type="button"
                    onClick={closeCreateModal}
                    className="btn btn-secondary btn-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn btn-primary btn-sm"
                  >
                    {loading ? 'Salvando...' : 'Salvar Programa'}
                  </button>
                </div>
              </form>
            ) : (
              /* Formulário: Programação Recorrente / Em Massa */
              <form onSubmit={handleCreateRecurrentPrograms} className="space-y-4 flex-1">
                <div>
                  <label className="field-label">
                    Título Modelo dos Programas *
                  </label>
                  <input
                    type="text"
                    required
                    value={recurrentTitle}
                    onChange={(e) => setRecurrentTitle(e.target.value)}
                    placeholder="Ex: Culto Divino de Sábado, Semana de Oração, Culto de Quarta"
                    className="input"
                  />
                </div>

                {/* Modo de Recorrência */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="field-label">
                      Tipo de Repetição *
                    </label>
                    <select
                      value={recurrenceMode}
                      onChange={(e) => setRecurrenceMode(e.target.value as 'WEEKLY_DAYS' | 'DAILY_RANGE')}
                      className="btn btn-secondary btn-sm w-full"
                    >
                      <option value="WEEKLY_DAYS">Dias Específicos da Semana (ex: Sábados)</option>
                      <option value="DAILY_RANGE">Período Contínuo (Todos os dias)</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">
                      Horário Padrão do Culto *
                    </label>
                    <input
                      type="time"
                      required
                      value={recurrentTime}
                      onChange={(e) => setRecurrentTime(e.target.value)}
                      className="input tabular-nums"
                    />
                  </div>
                </div>

                {/* Seleção de Dias da Semana (se WEEKLY_DAYS) */}
                {recurrenceMode === 'WEEKLY_DAYS' && (
                  <div>
                    <label className="field-label">
                      Repetir nestes dias da semana *
                    </label>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {WEEKDAY_OPTIONS.map((w) => (
                        <button
                          key={w.day}
                          type="button"
                          onClick={() => handleWeekdayToggle(w.day)}
                          className={`btn btn-sm btn-pill ${selectedWeekdays.includes(w.day) ? 'btn-primary' : 'btn-secondary'}`}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Período: Data Inicial e Data Final */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="field-label">
                      Data Inicial do Período *
                    </label>
                    <input
                      type="date"
                      required
                      value={recurrentStartDate}
                      onChange={(e) => setRecurrentStartDate(e.target.value)}
                      className="input"
                    />
                  </div>
                  <div>
                    <label className="field-label">
                      Data Final do Período *
                    </label>
                    <input
                      type="date"
                      required
                      value={recurrentEndDate}
                      onChange={(e) => setRecurrentEndDate(e.target.value)}
                      className="input"
                    />
                  </div>
                </div>

                {/* Banner de Prévia de Ocorrências Calculadas */}
                <div className="p-3 text-sm text-ink flex items-center justify-between panel-soft">
                  <span className="inline-flex items-center gap-2">
                    <ChartBar size={16} className="text-ink-muted shrink-0" />
                    <span>
                      Ocorrências detectadas no período: <strong className="text-ink font-semibold tabular-nums">{recurrencePreviewDates.length} programa(s)</strong>
                    </span>
                  </span>
                  {recurrencePreviewDates.length > 0 && (
                    <span className="tabular-nums meta-text">
                      ({recurrencePreviewDates[0]?.toLocaleDateString('pt-BR')} até {recurrencePreviewDates[recurrencePreviewDates.length - 1]?.toLocaleDateString('pt-BR')})
                    </span>
                  )}
                </div>

                {/* Departamentos Envolvidos */}
                <div>
                  <label className="field-label">
                    Departamentos que Devem Participar *
                  </label>
                  <p className="mb-2 meta-text">
                    Os líderes destes departamentos receberão avisos automáticos para configurar o cronograma das suas equipes.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {departments.map((dept) => (
                      <button
                        key={dept.id}
                        type="button"
                        onClick={() => handleRecurrentDeptToggle(dept.id)}
                        className={`btn btn-sm btn-pill ${recurrentDeptIds.includes(dept.id) ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {dept.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Vagas Modelo por Programa */}
                <div className="pt-2 border-t border-line">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-ink-muted">
                      Estrutura de Vagas / Funções Replicadas
                    </span>
                    <button
                      type="button"
                      onClick={handleAddRecurrentSlot}
                      className="text-sm text-ink font-semibold underline underline-offset-2 inline-flex items-center gap-1 min-h-touch"
                    >
                      <Plus size={14} weight="bold" /> Adicionar vaga no modelo
                    </button>
                  </div>

                  <div className="space-y-3">
                    {recurrentSlots.map((slot, index) => {
                      const dept = departments.find((d) => d.id === slot.departmentId);

                      return (
                        <div key={index} className="p-3.5 space-y-2 panel-soft">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              placeholder="Título da parte / função (ex: Louvor, Recepção)"
                              value={slot.title}
                              onChange={(e) => handleRecurrentSlotChange(index, 'title', e.target.value)}
                              className="btn btn-secondary btn-sm"
                            />
                            <select
                              value={slot.departmentId}
                              onChange={(e) => handleRecurrentSlotChange(index, 'departmentId', e.target.value)}
                              className="btn btn-secondary btn-sm"
                            >
                              {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <span className="block meta-text">Início</span>
                              <input
                                type="time"
                                required
                                value={slot.startsAtTime}
                                onChange={(e) => handleRecurrentSlotChange(index, 'startsAtTime', e.target.value)}
                                className="input min-h-[44px] py-2 tabular-nums"
                              />
                            </div>
                            <div>
                              <span className="block meta-text">Término</span>
                              <input
                                type="time"
                                required
                                value={slot.endsAtTime}
                                onChange={(e) => handleRecurrentSlotChange(index, 'endsAtTime', e.target.value)}
                                className="input min-h-[44px] py-2 tabular-nums"
                              />
                            </div>
                            <div>
                              <span className="block meta-text">Função</span>
                              <select
                                value={slot.functionId || ''}
                                onChange={(e) => handleRecurrentSlotChange(index, 'functionId', e.target.value)}
                                className="input min-h-[44px] py-2"
                              >
                                <option value="">Qualquer</option>
                                {dept?.functions.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex items-end justify-between">
                              <div>
                                <span className="block meta-text">Vagas</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={slot.requiredCount}
                                  onChange={(e) => handleRecurrentSlotChange(index, 'requiredCount', e.target.value)}
                                  className="input min-h-[44px] py-2 w-20 px-2 tabular-nums"
                                />
                              </div>
                              {recurrentSlots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRecurrentSlot(index)}
                                  className="btn btn-ghost btn-sm text-danger-ink"
                                >
                                  <Trash size={14} /> Remover
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <ScopedFeedback feedback={fb} scope={RECURRENT_SCOPE} />

                <div className="flex items-center justify-end space-x-3 pt-4 border-t border-line">
                  <button
                    type="button"
                    onClick={closeCreateModal}
                    className="btn btn-secondary btn-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading || recurrencePreviewDates.length === 0}
                    className="btn btn-primary btn-sm"
                  >
                    {loading ? 'Gerando Lote...' : `Criar ${recurrencePreviewDates.length} Programas em Massa`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

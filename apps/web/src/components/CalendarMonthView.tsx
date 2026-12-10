'use client';

import React, { useState, useMemo } from 'react';
import { CaretLeft, CaretRight, Clock, Buildings, Plus, X } from '@/components/Icons';
import { getLocalDateString } from '@revezo/domain';

export interface CalendarEventItem {
  id: string;
  title: string;
  date: string | Date; // ISO string ou objeto Date
  time?: string;
  departmentName?: string;
  departmentId?: string;
  status?: 'CONFIRMED' | 'PENDING' | 'PENDING_APPROVAL' | 'DECLINED' | 'SUBSTITUTED' | string;
  subtitle?: string;
  badgeVariant?: 'primary' | 'success' | 'warning' | 'info' | 'neutral';
  meta?: any;
}

export interface CalendarMonthViewProps {
  events: CalendarEventItem[];
  departments?: { id: string; name: string }[];
  selectedDepartmentId?: string;
  onSelectDepartmentId?: (deptId: string) => void;
  onEventClick?: (event: CalendarEventItem) => void;
  onAddEventClick?: (dateStr: string) => void;
  canAddEvent?: boolean;
  emptyStateMessage?: string;
}

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const WEEKDAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// ⚡ Bolt Optimization: Added React.memo to prevent unnecessary re-renders of the complex calendar grid.
// This is especially beneficial when parent components (like MinhaEscalaClient) re-render for unrelated state changes.
export const CalendarMonthView = React.memo(function CalendarMonthView({
  events,
  departments,
  selectedDepartmentId = '',
  onSelectDepartmentId,
  onEventClick,
  onAddEventClick,
  canAddEvent = false,
  emptyStateMessage = 'Nenhum compromisso agendado para este dia.',
}: CalendarMonthViewProps) {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedDayEvents, setSelectedDayEvents] = useState<{
    dateStr: string;
    formattedDate: string;
    events: CalendarEventItem[];
  } | null>(null);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Filtra eventos pelo departamento se houver seleção
  const filteredEvents = useMemo(() => {
    if (!selectedDepartmentId) return events;
    return events.filter((e) => e.departmentId === selectedDepartmentId);
  }, [events, selectedDepartmentId]);

  // Agrupa eventos por data no formato YYYY-MM-DD (America/Sao_Paulo)
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of filteredEvents) {
      const d = typeof ev.date === 'string' ? new Date(ev.date) : ev.date;
      if (isNaN(d.getTime())) continue;
      // Normaliza para string YYYY-MM-DD no fuso America/Sao_Paulo
      const dateKey = getLocalDateString(d, 'America/Sao_Paulo');
      const list = map.get(dateKey) || [];
      list.push(ev);
      map.set(dateKey, list);
    }
    return map;
  }, [filteredEvents]);

  // Gera a matriz do calendário (inclui dias dos meses anterior e posterior para fechar semanas completas)
  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    const firstDayWeekday = firstDayOfMonth.getDay(); // 0 a 6
    const totalDaysInMonth = lastDayOfMonth.getDate();

    const days: {
      date: Date;
      dateKey: string;
      isCurrentMonth: boolean;
      isToday: boolean;
      dayNumber: number;
      events: CalendarEventItem[];
    }[] = [];

    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // Dias do mês anterior
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = firstDayWeekday - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({
        date: d,
        dateKey: key,
        isCurrentMonth: false,
        isToday: key === todayKey,
        dayNumber: d.getDate(),
        events: eventsByDate.get(key) || [],
      });
    }

    // Dias do mês atual
    for (let i = 1; i <= totalDaysInMonth; i++) {
      const d = new Date(year, month, i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({
        date: d,
        dateKey: key,
        isCurrentMonth: true,
        isToday: key === todayKey,
        dayNumber: i,
        events: eventsByDate.get(key) || [],
      });
    }

    // Dias do próximo mês para completar 35 ou 42 células (múltiplo de 7)
    const remainingDays = 7 - (days.length % 7);
    if (remainingDays < 7) {
      for (let i = 1; i <= remainingDays; i++) {
        const d = new Date(year, month + 1, i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        days.push({
          date: d,
          dateKey: key,
          isCurrentMonth: false,
          isToday: key === todayKey,
          dayNumber: d.getDate(),
          events: eventsByDate.get(key) || [],
        });
      }
    }

    return days;
  }, [year, month, eventsByDate]);

  const handleOpenDayModal = (day: (typeof calendarDays)[0]) => {
    const formatted = day.date.toLocaleDateString('pt-BR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    setSelectedDayEvents({
      dateStr: day.dateKey,
      formattedDate: formatted.charAt(0).toUpperCase() + formatted.slice(1),
      events: day.events,
    });
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'CONFIRMED':
        return <span className="badge-soft bg-success-soft text-success-ink">Confirmado</span>;
      case 'PENDING':
        return <span className="badge-soft bg-warning-soft text-warning-ink">Aguardando Voluntário</span>;
      case 'PENDING_APPROVAL':
        return <span className="badge-soft bg-warning-soft text-warning-ink">Aguardando Líder</span>;
      case 'DECLINED':
        return <span className="badge-soft bg-danger-soft text-danger-ink">Recusado</span>;
      case 'SUBSTITUTED':
        return <span className="badge-soft bg-info-soft text-ink">Substituído</span>;
      default:
        return null;
    }
  };

  // Vaga aberta ou pendência de aprovação recebe o ponto de aviso; as demais, o ponto da cor da igreja
  const isAttentionStatus = (status?: string) => status === 'PENDING' || status === 'PENDING_APPROVAL';

  return (
    <div className="card p-4 sm:p-6">
      {/* Cabeçalho do mês: navegação e filtro */}
      <div className="mb-6 flex flex-col justify-between gap-4 border-b border-line pb-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <button type="button" onClick={handlePrevMonth} aria-label="Mês anterior" className="btn-icon">
            <CaretLeft size={18} weight="bold" />
          </button>
          <button type="button" onClick={handleToday} className="btn btn-secondary btn-sm btn-pill">
            Hoje
          </button>
          <button type="button" onClick={handleNextMonth} aria-label="Próximo mês" className="btn-icon">
            <CaretRight size={18} weight="bold" />
          </button>
          <h2 className="section-title">
            {MONTH_NAMES[month]} <span className="font-normal text-ink-muted tabular-nums">{year}</span>
          </h2>
        </div>

        {departments && departments.length > 0 && onSelectDepartmentId && (
          <div className="flex items-center gap-2">
            <label htmlFor="calendar-dept-filter" className="hidden text-sm font-medium text-ink-muted sm:inline">
              Departamento:
            </label>
            <select
              id="calendar-dept-filter"
              value={selectedDepartmentId}
              onChange={(e) => onSelectDepartmentId(e.target.value)}
              className="input min-h-touch w-full py-2 sm:w-auto"
            >
              <option value="">Todos os Departamentos</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Dias da semana */}
      <div className="mb-2 grid grid-cols-7 gap-1 py-1 text-center text-xs font-medium text-ink-muted sm:gap-2">
        {WEEKDAY_NAMES.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>

      {/* Grade de dias: círculos de 40px, com ponto indicando escala ou vaga aberta */}
      <div className="grid grid-cols-7 gap-y-2">
        {calendarDays.map((day) => {
          const count = day.events.length;
          const hasAttention = day.events.some((ev) => isAttentionStatus(ev.status));
          const hasRegular = day.events.some((ev) => !isAttentionStatus(ev.status));
          const isSelected = selectedDayEvents?.dateStr === day.dateKey;
          const label = `${day.date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}${
            count > 0 ? `, ${count} ${count === 1 ? 'compromisso' : 'compromissos'}` : ''
          }`;
          return (
            <button
              key={day.dateKey}
              type="button"
              onClick={() => handleOpenDayModal(day)}
              aria-label={label}
              aria-current={day.isToday ? 'date' : undefined}
              className="group flex min-h-[52px] w-full cursor-pointer flex-col items-center justify-start gap-1 rounded-control py-0.5 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <span
                className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-ink font-medium text-white'
                    : day.isToday
                    ? 'border border-ink font-medium text-ink group-hover:bg-surface-strong'
                    : day.isCurrentMonth
                    ? 'text-ink group-hover:bg-surface-strong'
                    : 'text-ink-muted group-hover:bg-surface-strong'
                }`}
              >
                {day.dayNumber}
              </span>
              <span className="flex h-1.5 items-center gap-1" aria-hidden="true">
                {hasRegular && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                {hasAttention && <span className="h-1.5 w-1.5 rounded-full bg-warning-ink" />}
              </span>
            </button>
          );
        })}
      </div>

      {/* Modal de detalhes do dia */}
      {selectedDayEvents && (
        <div className="scrim">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="calendar-day-title"
            className="menu-panel flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-line p-4 sm:p-5">
              <div>
                <span className="meta-text">Programação e escalas</span>
                <h3 id="calendar-day-title" className="text-lg font-semibold text-ink">
                  {selectedDayEvents.formattedDate}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayEvents(null)}
                className="btn-icon"
                aria-label="Fechar modal"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
              {selectedDayEvents.events.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="meta-text">{emptyStateMessage}</p>
                  {canAddEvent && onAddEventClick && (
                    <button
                      type="button"
                      onClick={() => {
                        const dateKey = selectedDayEvents.dateStr;
                        setSelectedDayEvents(null);
                        onAddEventClick(dateKey);
                      }}
                      className="btn btn-primary btn-sm mt-3"
                    >
                      <Plus size={16} weight="bold" /> Criar Compromisso Neste Dia
                    </button>
                  )}
                </div>
              ) : (
                selectedDayEvents.events.map((ev) => {
                  const content = (
                    <>
                      <div className="mb-1 flex items-start justify-between gap-2">
                        <h4 className="text-sm font-medium leading-snug text-ink">{ev.title}</h4>
                        {getStatusBadge(ev.status)}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                        {ev.time && (
                          <span className="inline-flex items-center gap-1 font-medium text-ink">
                            <Clock size={14} className="shrink-0 text-ink-muted" />
                            <span className="tabular-nums">{ev.time}</span>
                          </span>
                        )}
                        {ev.departmentName && (
                          <span className="inline-flex items-center gap-1">
                            <Buildings size={14} className="shrink-0 text-ink-muted" />
                            {ev.departmentName}
                          </span>
                        )}
                      </div>

                      {ev.subtitle && (
                        <p className="meta-text mt-2 border-t border-line-soft pt-2">{ev.subtitle}</p>
                      )}
                    </>
                  );
                  return onEventClick ? (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => {
                        setSelectedDayEvents(null);
                        onEventClick(ev);
                      }}
                      className="card card-hover block w-full p-4 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      {content}
                    </button>
                  ) : (
                    <div key={ev.id} className="card p-4">
                      {content}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-line p-4">
              {canAddEvent && onAddEventClick ? (
                <button
                  type="button"
                  onClick={() => {
                    const dateKey = selectedDayEvents.dateStr;
                    setSelectedDayEvents(null);
                    onAddEventClick(dateKey);
                  }}
                  className="btn btn-primary btn-sm"
                >
                  <Plus size={16} weight="bold" /> Novo Compromisso
                </button>
              ) : (
                <div />
              )}
              <button type="button" onClick={() => setSelectedDayEvents(null)} className="btn btn-secondary btn-sm">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

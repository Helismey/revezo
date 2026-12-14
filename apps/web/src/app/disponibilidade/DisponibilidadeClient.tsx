'use client';

import React, { useState } from 'react';
import { FieldError, ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { useConfirm } from '@/components/Modal';
import { formatWeekdayPtBr } from '@revezo/domain';

export interface UnavailablePeriodItem {
  id: string;
  from: string;
  to: string;
}

interface DisponibilidadeClientProps {
  initialPreferredWeekdays: number[];
  initialUnavailablePeriods: UnavailablePeriodItem[];
}

const ALL_WEEKDAYS = [
  { day: 0, label: 'Domingo', short: 'Dom' },
  { day: 1, label: 'Segunda-feira', short: 'Seg' },
  { day: 2, label: 'Terça-feira', short: 'Ter' },
  { day: 3, label: 'Quarta-feira', short: 'Qua' },
  { day: 4, label: 'Quinta-feira', short: 'Qui' },
  { day: 5, label: 'Sexta-feira', short: 'Sex' },
  { day: 6, label: 'Sábado', short: 'Sáb' },
];

export function DisponibilidadeClient({
  initialPreferredWeekdays,
  initialUnavailablePeriods,
}: DisponibilidadeClientProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [preferredWeekdays, setPreferredWeekdays] = useState<number[]>(initialPreferredWeekdays);
  const [unavailablePeriods, setUnavailablePeriods] = useState<UnavailablePeriodItem[]>(
    initialUnavailablePeriods
  );

  const [savingWeekdays, setSavingWeekdays] = useState(false);
  const [addingPeriod, setAddingPeriod] = useState(false);
  const [removingPeriodId, setRemovingPeriodId] = useState<string | null>(null);

  const [newFromDate, setNewFromDate] = useState('');
  const [newToDate, setNewToDate] = useState('');

  const fb = useScopedFeedback();
  const WEEKDAYS_SCOPE = scopes.item('dias-preferidos');
  const NEW_PERIOD_SCOPE = scopes.item('novo-periodo');
  const PERIODS_SCOPE = scopes.item('periodos');

  const toggleWeekday = (day: number) => {
    fb.clear(WEEKDAYS_SCOPE);
    if (preferredWeekdays.includes(day)) {
      setPreferredWeekdays(preferredWeekdays.filter((d) => d !== day));
    } else {
      setPreferredWeekdays([...preferredWeekdays, day].sort((a, b) => a - b));
    }
  };

  const handleSaveWeekdays = async () => {
    fb.clear(WEEKDAYS_SCOPE);
    setSavingWeekdays(true);

    try {
      const res = await fetch('/api/disponibilidade/preferencias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekdays: preferredWeekdays }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(WEEKDAYS_SCOPE, data.error || 'Não foi possível salvar suas preferências.');
        return;
      }

      fb.success(WEEKDAYS_SCOPE, 'Dias preferidos atualizados com sucesso.');
    } catch {
      fb.error(WEEKDAYS_SCOPE, 'Erro de conexão ao salvar preferências.');
    } finally {
      setSavingWeekdays(false);
    }
  };

  const handleAddPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clearTree(NEW_PERIOD_SCOPE);
    if (!newFromDate || !newToDate) {
      if (!newFromDate) fb.error(scopes.field('inicio', NEW_PERIOD_SCOPE), 'Selecione a data de início e a data de término.');
      else fb.error(scopes.field('fim', NEW_PERIOD_SCOPE), 'Selecione a data de início e a data de término.');
      return;
    }

    if (new Date(`${newFromDate}T00:00:00Z`).getTime() > new Date(`${newToDate}T23:59:59Z`).getTime()) {
      fb.error(scopes.field('fim', NEW_PERIOD_SCOPE), 'A data de término deve ser posterior ou igual à data de início.');
      return;
    }

    setAddingPeriod(true);

    try {
      const res = await fetch('/api/disponibilidade/indisponibilidade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: new Date(`${newFromDate}T00:00:00Z`).toISOString(),
          to: new Date(`${newToDate}T23:59:59Z`).toISOString(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(NEW_PERIOD_SCOPE, data.error || 'Não foi possível adicionar o período de indisponibilidade.');
        return;
      }

      setUnavailablePeriods((prev) =>
        [...prev, data.period].sort(
          (a, b) => new Date(a.from).getTime() - new Date(b.from).getTime()
        )
      );
      setNewFromDate('');
      setNewToDate('');
      fb.success(NEW_PERIOD_SCOPE, 'Período de indisponibilidade registrado com sucesso.');
    } catch {
      fb.error(NEW_PERIOD_SCOPE, 'Erro de conexão ao cadastrar período.');
    } finally {
      setAddingPeriod(false);
    }
  };

  const handleRemovePeriod = async (id: string) => {
    const ok = await confirm({
      title: 'Remover ausência',
      description: 'Deseja realmente remover este período de ausência?',
      confirmLabel: 'Remover',
    });
    if (!ok) return;

    fb.clear(scopes.item(`periodo-${id}`));
    setRemovingPeriodId(id);

    try {
      const res = await fetch('/api/disponibilidade/indisponibilidade', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ availabilityId: id }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(scopes.item(`periodo-${id}`), data.error || 'Não foi possível remover o período.');
        return;
      }

      setUnavailablePeriods((prev) => prev.filter((p) => p.id !== id));
      fb.success(PERIODS_SCOPE, 'Período removido com sucesso.');
    } catch {
      fb.error(scopes.item(`periodo-${id}`), 'Erro de conexão ao remover período.');
    } finally {
      setRemovingPeriodId(null);
    }
  };

  return (
    <div className="space-y-6">
      {confirmDialog}

      {/* Seção 1: Dias da Semana Preferidos */}
      <div className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="section-title">
            Dias preferidos para servir
          </h2>
          <p className="meta-text mt-1 leading-relaxed">
            Selecione os dias da semana em que você tem disponibilidade para servir. Se você não marcar nenhum dia, o sistema entenderá que você pode servir em qualquer dia da semana.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4 md:grid-cols-7">
          {ALL_WEEKDAYS.map((wd) => {
            const isSelected = preferredWeekdays.includes(wd.day);
            return (
              <button
                key={wd.day}
                type="button"
                onClick={() => toggleWeekday(wd.day)}
                className={`btn btn-sm btn-pill flex-col gap-0 px-3 py-2 ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={isSelected}
              >
                <span className="text-xs">{wd.short}</span>
                <span className="text-sm">{wd.label}</span>
              </button>
            );
          })}
        </div>

        <ScopedFeedback feedback={fb} scope={WEEKDAYS_SCOPE} />

        <div className="flex flex-col justify-between gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
          <p className="meta-text">
            {preferredWeekdays.length === 0 ? (
              <span className="font-medium text-ink">
                Disponibilidade aberta: você pode ser escalado em qualquer dia.
              </span>
            ) : (
              <span>
                Preferência por:{' '}
                <strong className="font-medium text-ink">
                  {preferredWeekdays.map((d) => formatWeekdayPtBr(d)).join(', ')}
                </strong>
              </span>
            )}
          </p>

          <button
            type="button"
            onClick={handleSaveWeekdays}
            disabled={savingWeekdays}
            className="btn btn-primary self-start sm:self-auto"
          >
            {savingWeekdays ? 'Salvando...' : 'Salvar dias preferidos'}
          </button>
        </div>
      </div>

      {/* Seção 2: Períodos de Indisponibilidade */}
      <div className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="section-title">
            Períodos de ausência e indisponibilidade
          </h2>
          <p className="meta-text mt-1 leading-relaxed">
            Vai viajar, tirar férias ou terá um compromisso inadiável? Cadastre o período aqui para que os gestores não escalem você nessas datas.
          </p>
        </div>

        {/* Formulário para adicionar novo período */}
        <form
          onSubmit={handleAddPeriod}
          className="panel-soft space-y-4 p-4"
        >
          <h3 className="text-sm font-medium text-ink-muted">
            Registrar nova ausência
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="period-from"
                className="field-label"
              >
                Data de início
              </label>
              <input
                id="period-from"
                type="date"
                value={newFromDate}
                onChange={(e) => {
                  setNewFromDate(e.target.value);
                  fb.clearTree(NEW_PERIOD_SCOPE);
                }}
                {...fb.fieldProps('inicio', NEW_PERIOD_SCOPE)}
                required
                className="input"
              />
              <FieldError feedback={fb} name="inicio" parent={NEW_PERIOD_SCOPE} />
            </div>

            <div>
              <label
                htmlFor="period-to"
                className="field-label"
              >
                Data de término
              </label>
              <input
                id="period-to"
                type="date"
                value={newToDate}
                onChange={(e) => {
                  setNewToDate(e.target.value);
                  fb.clearTree(NEW_PERIOD_SCOPE);
                }}
                {...fb.fieldProps('fim', NEW_PERIOD_SCOPE)}
                required
                className="input"
              />
              <FieldError feedback={fb} name="fim" parent={NEW_PERIOD_SCOPE} />
            </div>
          </div>

          <ScopedFeedback feedback={fb} scope={NEW_PERIOD_SCOPE} />

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={addingPeriod || !newFromDate || !newToDate}
              className="btn btn-primary"
            >
              {addingPeriod ? 'Adicionando...' : 'Adicionar período'}
            </button>
          </div>
        </form>

        {/* Lista de períodos cadastrados */}
        <div className="space-y-3 pt-2">
          <h3 className="text-sm font-medium text-ink-muted">
            Períodos cadastrados ({unavailablePeriods.length})
          </h3>

          <ScopedFeedback feedback={fb} scope={PERIODS_SCOPE} />

          {unavailablePeriods.length === 0 ? (
            <div className="rounded-surface border border-dashed border-line p-6 text-center">
              <p className="meta-text">
                Nenhum período de ausência cadastrado. Quando precisar se ausentar em dias de escala, registre as datas acima.
              </p>
            </div>
          ) : (
            <div className="card divide-y divide-line overflow-hidden">
              {unavailablePeriods.map((period) => {
                const fromFormatted = new Date(period.from).toLocaleDateString('pt-BR', {
                  timeZone: 'UTC',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                });
                const toFormatted = new Date(period.to).toLocaleDateString('pt-BR', {
                  timeZone: 'UTC',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                });

                const isRemoving = removingPeriodId === period.id;

                return (
                  <div key={period.id}>
                  <div className="flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger" aria-hidden="true" />
                      <div>
                        <span className="block text-sm font-medium tabular-nums text-ink">
                          {fromFormatted} até {toFormatted}
                        </span>
                        <span className="meta-text">
                          Indisponível para ser escalado neste intervalo
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemovePeriod(period.id)}
                      disabled={isRemoving}
                      className="btn btn-ghost btn-sm text-danger-ink"
                    >
                      {isRemoving ? 'Removendo...' : 'Remover'}
                    </button>
                  </div>
                  <ScopedFeedback feedback={fb} scope={scopes.item(`periodo-${period.id}`)} className="px-4 pb-4" />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

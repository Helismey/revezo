'use client';

import React, { useId, useState } from 'react';

interface InlineConfirmProps {
  /** Rótulo do botão que abre a confirmação. */
  triggerLabel: React.ReactNode;
  /** Pergunta mostrada no próprio item (ex.: 'Rejeitar o cadastro de João?'). */
  question: string;
  /** Rótulo do botão que confirma (ex.: 'Confirmar rejeição'). */
  confirmLabel: string;
  onConfirm: (reason?: string) => void;
  /** Mostra um campo opcional de motivo. */
  withReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonMaxLength?: number;
  variant?: 'danger' | 'primary';
  disabled?: boolean;
  triggerClassName?: string;
}

/**
 * Confirmação explícita no próprio item, sem modal: o botão vira uma pergunta com
 * "Confirmar" e "Cancelar". Preserva o motivo digitado se a pessoa cancelar e reabrir.
 */
export function InlineConfirm({
  triggerLabel,
  question,
  confirmLabel,
  onConfirm,
  withReason = false,
  reasonLabel = 'Motivo (opcional)',
  reasonPlaceholder,
  reasonMaxLength = 300,
  variant = 'danger',
  disabled = false,
  triggerClassName = 'btn btn-secondary btn-sm text-danger-ink',
}: InlineConfirmProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const reasonId = useId();

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={triggerClassName}
      >
        {triggerLabel}
      </button>
    );
  }

  return (
    <div role="group" aria-label={question} className="panel-soft w-full space-y-2 p-3 text-sm sm:max-w-sm">
      <p className="font-medium text-ink">{question}</p>
      {withReason && (
        <div>
          <label htmlFor={reasonId} className="field-label">
            {reasonLabel}
          </label>
          <textarea
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={reasonMaxLength}
            rows={2}
            placeholder={reasonPlaceholder}
            className="input"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setOpen(false);
            onConfirm(withReason && reason.trim() ? reason.trim() : undefined);
          }}
          className={`btn btn-sm ${variant === 'danger' ? 'btn-danger' : 'btn-primary'}`}
        >
          {confirmLabel}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-secondary btn-sm">
          Cancelar
        </button>
      </div>
    </div>
  );
}

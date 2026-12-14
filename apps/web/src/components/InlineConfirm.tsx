'use client';

import React, { useEffect, useId, useRef, useState } from 'react';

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
  const questionId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  // Foco: ao abrir vai para o motivo (se houver) ou para o botão mais seguro ("Cancelar" na ação
  // destrutiva); ao cancelar volta para o botão que abriu. Quem usa teclado ou leitor de tela
  // não fica perdido.
  useEffect(() => {
    if (open) {
      (withReason ? reasonRef.current : variant === 'danger' ? cancelRef.current : confirmRef.current)?.focus();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [open, withReason, variant]);

  const cancel = () => {
    restoreFocus.current = true;
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className={triggerClassName}
      >
        {triggerLabel}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={question}
      aria-describedby={questionId}
      className="panel-soft w-full space-y-2 p-3 text-sm sm:max-w-sm"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      <p id={questionId} className="font-medium text-ink">
        {question}
      </p>
      {withReason && (
        <div>
          <label htmlFor={reasonId} className="field-label">
            {reasonLabel}
          </label>
          <textarea
            id={reasonId}
            ref={reasonRef}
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
          ref={confirmRef}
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
        <button ref={cancelRef} type="button" onClick={cancel} className="btn btn-secondary btn-sm">
          Cancelar
        </button>
      </div>
    </div>
  );
}

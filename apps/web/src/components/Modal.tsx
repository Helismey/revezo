'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X, CircleNotch } from './Icons';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Componente de Modal acessível (WCAG 2.1 AA):
 * - role="dialog" e aria-modal="true"
 * - aria-labelledby vinculado ao título
 * - Fechamento via tecla Escape e clique no backdrop
 * - Gerenciamento de foco ao abrir e restauração ao fechar
 */
export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  children,
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    dialogRef.current?.focus();

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="scrim items-end p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`max-h-[90vh] w-full ${maxWidthClass} space-y-4 overflow-y-auto rounded-t-sheet border border-line bg-surface p-6 focus:outline-hidden sm:rounded-surface`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="section-title">
              {title}
            </h2>
            {subtitle && <p className="meta-text mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="btn-icon shrink-0"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (inputValue?: string) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  withInput?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  loading?: boolean;
}

/**
 * Diálogo acessível do Design System para substituir confirm() e prompt() nativos do navegador.
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
  withInput = false,
  inputLabel = 'Motivo (opcional)',
  inputPlaceholder = 'Digite aqui...',
  loading = false,
}: ConfirmDialogProps) {
  const [inputValue, setInputValue] = React.useState('');
  const inputId = React.useId();

  useEffect(() => {
    if (isOpen) {
      setInputValue('');
    }
  }, [isOpen]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <p className="meta-text whitespace-pre-line leading-relaxed">{description}</p>

      {withInput && (
        <div>
          <label htmlFor={inputId} className="field-label">
            {inputLabel}
          </label>
          <input
            id={inputId}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={inputPlaceholder}
            maxLength={300}
            className="input"
          />
        </div>
      )}

      <div className="divider flex flex-col-reverse gap-3 pt-4 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="btn btn-secondary"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => onConfirm(withInput ? inputValue.trim() || undefined : undefined)}
          className={`btn ${variant === 'danger' ? 'btn-danger' : 'btn-primary'}`}
        >
          {loading && <CircleNotch size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {loading ? 'Processando...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
}

/**
 * Substitui window.confirm() por um diálogo do Design System, mantendo o fluxo assíncrono:
 * `if (!(await confirm({ ... }))) return;`. Renderize `confirmDialog` uma vez no componente.
 */
export function useConfirm() {
  const [state, setState] = React.useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const confirm = React.useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setState({ ...options, resolve });
      }),
    [],
  );

  const settle = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
  };

  const confirmDialog = (
    <ConfirmDialog
      isOpen={state !== null}
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
      title={state?.title ?? ''}
      description={state?.description ?? ''}
      confirmLabel={state?.confirmLabel}
      cancelLabel={state?.cancelLabel}
      variant={state?.variant}
    />
  );

  return { confirm, confirmDialog };
}

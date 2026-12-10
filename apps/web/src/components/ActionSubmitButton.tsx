'use client';

import React from 'react';
import { useFormStatus } from 'react-dom';
import { CircleNotch } from './Icons';

interface ActionSubmitButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  pendingText?: string;
  children: React.ReactNode;
}

/**
 * Botão de submissão para Server Actions que exibe estado de carregamento instantâneo
 * e previne cliques duplicados (double-submit) via useFormStatus.
 *
 * Durante o envio mostra um spinner (decorativo) e o `pendingText`. O botão fica com
 * `aria-busy` e um aviso `role="status"` (apenas para leitor de tela) anuncia o andamento.
 * Com `prefers-reduced-motion` o spinner fica estático; o texto continua indicando o estado.
 */
export function ActionSubmitButton({
  pendingText = 'Salvando...',
  children,
  className = '',  // Sem classe 'btn*' informada, assume o botão primário padrão
  disabled,
  ...props
}: ActionSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <>
      <button
        type="submit"
        disabled={pending || disabled}
        aria-busy={pending}
        className={className.includes('btn') ? className : `btn btn-primary ${className}`.trim()}
        {...props}
      >
        {pending ? (
          <span className="inline-flex items-center justify-center gap-2">
            <CircleNotch
              size={16}
              className="shrink-0 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            {pendingText}
          </span>
        ) : (
          children
        )}
      </button>
      <span role="status" className="sr-only">
        {pending ? pendingText : ''}
      </span>
    </>
  );
}

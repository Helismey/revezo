import React from 'react';
import { AlertBanner } from '../AlertBanner';
import { scopes, type FeedbackScope } from './feedbackState';
import type { ScopedFeedback as ScopedFeedbackApi } from './useScopedFeedback';

interface ScopedFeedbackProps {
  feedback: ScopedFeedbackApi;
  scope: FeedbackScope;
  className?: string;
}

/**
 * Mostra o feedback de UM escopo, no lugar onde foi colocado (topo da página,
 * dentro do modal, na linha do item). Reaproveita o AlertBanner (role alert para
 * erro, status para os demais).
 */
export function ScopedFeedback({ feedback, scope, className = '' }: ScopedFeedbackProps) {
  const entry = feedback.get(scope);
  if (!entry) return null;
  return (
    <div data-feedback-scope={scope} className={className}>
      <AlertBanner
        type={entry.type}
        title={entry.title}
        message={entry.message}
        actions={
          entry.retry ? (
            <button type="button" onClick={entry.retry} className="btn btn-secondary btn-sm">
              {entry.retryLabel ?? 'Tentar de novo'}
            </button>
          ) : undefined
        }
      />
    </div>
  );
}

interface FieldErrorProps {
  feedback: ScopedFeedbackApi;
  /** Nome do campo (escopo `campo:<nome>`). */
  name: string;
  /** Escopo pai (modal, item, aba) quando o campo está dentro dele. */
  parent?: FeedbackScope;
  className?: string;
}

/**
 * Erro de campo, junto ao campo. Ligue o campo com `{...feedback.fieldProps(name, parent)}`
 * para aria-invalid e aria-describedby.
 */
export function FieldError({ feedback, name, parent, className = '' }: FieldErrorProps) {
  const scope = scopes.field(name, parent);
  const entry = feedback.get(scope);
  if (!entry) return null;
  return (
    <p
      id={feedback.fieldErrorId(scope)}
      role="alert"
      data-feedback-scope={scope}
      className={`field-error ${className}`.trim()}
    >
      {entry.message}
    </p>
  );
}

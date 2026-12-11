import React from 'react';

export type AlertType = 'sucesso' | 'erro' | 'advertencia' | 'info';

interface AlertBannerProps {
  type: AlertType;
  title?: string;
  message: string;
  className?: string;
  /** Ação opcional à direita (ex.: "Tentar de novo"). */
  actions?: React.ReactNode;
}

export function AlertBanner({ type, title, message, className = '', actions }: AlertBannerProps) {
  let containerClasses = '';
  let borderClasses = '';
  let textClasses = '';

  switch (type) {
    case 'sucesso':
      containerClasses = 'bg-success-soft text-success-ink';
      borderClasses = 'border-l-4 border-success';
      textClasses = 'text-success-ink';
      break;
    case 'erro':
      containerClasses = 'bg-danger-soft text-danger-ink';
      borderClasses = 'border-l-4 border-danger';
      textClasses = 'text-danger-ink';
      break;
    case 'advertencia':
      containerClasses = 'bg-warning-soft text-warning-ink';
      borderClasses = 'border-l-4 border-warning';
      textClasses = 'text-warning-ink';
      break;
    case 'info':
    default:
      containerClasses = 'bg-info-soft text-ink';
      borderClasses = 'border-l-4 border-primary';
      textClasses = 'text-ink';
      break;
  }

  return (
    <div
      role={type === 'erro' ? 'alert' : 'status'}
      aria-live={type === 'erro' ? 'assertive' : 'polite'}
      className={`rounded-control p-4 ${containerClasses} ${borderClasses} ${className} flex items-start gap-3`}
    >
      <div className="flex-1 text-sm">
        {title && <span className="font-semibold block mb-0.5">{title}</span>}
        <span className={textClasses}>{message}</span>
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

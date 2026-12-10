import React from 'react';

export default function GlobalLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-6 py-12 motion-safe:animate-pulse"
    >
      <div className="space-y-2">
        <div className="h-8 w-56 rounded-control bg-surface-strong" />
        <div className="h-4 w-80 max-w-full rounded-control bg-surface-strong" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card h-36 p-6" />
        <div className="card h-36 p-6" />
      </div>

      <span className="sr-only">Carregando informações da escala...</span>
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

interface ChurchSelectorProps {
  currentChurch: {
    id: string;
    name: string;
    slug: string;
  } | null;
  availableChurches: {
    id: string;
    name: string;
    slug: string;
  }[];
  canSwitch: boolean;
}

export function ChurchSelector({ currentChurch, availableChurches, canSwitch }: ChurchSelectorProps) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  if (!canSwitch || availableChurches.length <= 1) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span className="block max-w-[140px] truncate text-sm font-medium leading-tight text-ink sm:max-w-[160px] lg:max-w-[200px] sm:text-base">
          {currentChurch?.name || 'Revezo'}
        </span>
      </div>
    );
  }

  const handleSelectChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const targetId = e.target.value;
    if (!targetId || targetId === currentChurch?.id) return;

    setSwitching(true);
    setSwitchError(null);
    try {
      const res = await fetch('/api/igrejas/alternar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ churchId: targetId }),
      });

      if (res.ok) {
        router.refresh();
      } else {
        setSwitchError('Não foi possível alternar de congregação.');
      }
    } catch {
      setSwitchError('Erro de conexão ao alternar congregação.');
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative min-w-0">
        <select
          value={currentChurch?.id || ''}
          onChange={handleSelectChange}
          disabled={switching}
          aria-label="Selecionar congregação ativa"
          className="min-h-[44px] max-w-[160px] cursor-pointer appearance-none truncate rounded-control border border-field-border bg-surface py-2 pl-3 pr-8 text-sm font-medium text-ink transition-colors hover:bg-surface-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 sm:max-w-[240px]"
        >
          {availableChurches.map((church) => (
            <option key={church.id} value={church.id}>
              {church.name}
            </option>
          ))}
        </select>
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-ink-muted">
          <svg className="h-4 w-4 fill-current" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
          </svg>
        </div>
      </div>
      {switching && <span className="hidden text-xs text-ink-muted motion-safe:animate-pulse sm:inline">Carregando...</span>}
      {switchError && (
        <span role="alert" className="text-xs font-medium text-danger-ink">
          {switchError}
        </span>
      )}
    </div>
  );
}

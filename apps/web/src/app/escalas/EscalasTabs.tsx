'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { OpenSlotSuggestion } from '@revezo/db';
import { ScrollTabs } from '@/components/ScrollTabs';
import { ListChecks, Warning } from '@/components/Icons';
import type { EscalasAba } from '@/lib/escalas-url';
import {
  EscalasClient,
  type AvailableVolunteer,
  type SerializedProgram,
} from './EscalasClient';
import { VagasAbertasClient } from './VagasAbertasClient';

interface EscalasTabsProps {
  /** Aba decidida no servidor (parâmetro `aba`, programa pedido ou presença de vagas abertas). */
  aba: EscalasAba;
  programs: SerializedProgram[];
  volunteers: AvailableVolunteer[];
  /** Só vem preenchido quando `aba === 'vagas'`; `null` nas outras (as sugestões não são calculadas). */
  openSlots: OpenSlotSuggestion[] | null;
  /** Quantidade de partes futuras incompletas, para o selo da aba. */
  vagasAbertasCount: number;
  canManageAll: boolean;
  managedDepartmentIds: string[];
  initialProgramId?: string;
}

/**
 * `/escalas` com duas abas ("Montagem" e "Vagas abertas") que ficam montadas ao mesmo tempo, só
 * uma visível. Assim programa selecionado, parte aberta, prévia da geração, modais e filtros
 * sobrevivem à troca de aba. A troca grava `?aba=` na URL (`router.replace`); as sugestões da aba
 * Vagas só são calculadas no servidor quando ela está ativa.
 */
export function EscalasTabs({
  aba,
  programs,
  volunteers,
  openSlots,
  vagasAbertasCount,
  canManageAll,
  managedDepartmentIds,
  initialProgramId,
}: EscalasTabsProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<EscalasAba>(aba);
  const [, startTransition] = useTransition();

  // Navegação externa para a mesma rota (ex.: card da home, link de notificação) troca a aba.
  useEffect(() => {
    setTab(aba);
  }, [aba]);

  const selectTab = (next: EscalasAba) => {
    if (next === tab) return;
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set('aba', next);
    startTransition(() => {
      router.replace(`/escalas?${params.toString()}`, { scroll: false });
    });
  };

  return (
    <div className="space-y-6">
      <ScrollTabs ariaLabel="Seções de escalas">
        <button
          type="button"
          role="tab"
          id="tab-montagem"
          aria-selected={tab === 'montagem'}
          aria-controls="painel-montagem"
          onClick={() => selectTab('montagem')}
          className={`tab whitespace-nowrap ${tab === 'montagem' ? 'border-ink text-ink' : ''}`}
        >
          <ListChecks size={18} weight={tab === 'montagem' ? 'fill' : 'regular'} />
          <span>Montagem</span>
        </button>
        <button
          type="button"
          role="tab"
          id="tab-vagas"
          aria-selected={tab === 'vagas'}
          aria-controls="painel-vagas"
          onClick={() => selectTab('vagas')}
          className={`tab whitespace-nowrap ${tab === 'vagas' ? 'border-ink text-ink' : ''}`}
        >
          <Warning size={18} weight={tab === 'vagas' ? 'fill' : 'regular'} />
          <span>Vagas abertas</span>
          {vagasAbertasCount > 0 && <span className="badge-soft tabular-nums">{vagasAbertasCount}</span>}
        </button>
      </ScrollTabs>

      <div role="tabpanel" id="painel-montagem" aria-labelledby="tab-montagem" hidden={tab !== 'montagem'}>
        <EscalasClient
          programs={programs}
          volunteers={volunteers}
          isManagerOrAdmin
          canManageAll={canManageAll}
          managedDepartmentIds={managedDepartmentIds}
          initialProgramId={initialProgramId}
          active={tab === 'montagem'}
        />
      </div>

      <div role="tabpanel" id="painel-vagas" aria-labelledby="tab-vagas" hidden={tab !== 'vagas'}>
        <VagasAbertasClient openSlots={tab === 'vagas' ? openSlots : null} active={tab === 'vagas'} />
      </div>
    </div>
  );
}

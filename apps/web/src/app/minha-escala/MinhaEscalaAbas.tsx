'use client';

import React from 'react';
import Link from 'next/link';
import { ScrollTabs } from '@/components/ScrollTabs';
import { CalendarCheck, CalendarBlank, ArrowsLeftRight } from '@/components/Icons';
import { MINHA_ESCALA_ABAS, type MinhaEscalaAbaId } from './abas';

interface MinhaEscalaAbasProps {
  ativa: MinhaEscalaAbaId;
  /** Escalas ainda não confirmadas (a pendência da aba "Escalas"). */
  naoConfirmadas: number;
  /** Trocas recebidas aguardando resposta (a pendência da aba "Trocas"). */
  trocasRecebidas: number;
}

const ICONES: Record<MinhaEscalaAbaId, typeof CalendarCheck> = {
  escalas: CalendarCheck,
  trocas: ArrowsLeftRight,
  disponibilidade: CalendarBlank,
};

/**
 * Abas de /minha-escala. Cada aba é um link (`?aba=`): o servidor só carrega os dados da aba ativa
 * e o endereço da aba pode ser compartilhado ou salvo. Para acrescentar uma aba, edite `abas.ts`.
 */
export function MinhaEscalaAbas({ ativa, naoConfirmadas, trocasRecebidas }: MinhaEscalaAbasProps) {
  return (
    <ScrollTabs ariaLabel="Seções de Minha escala">
      {MINHA_ESCALA_ABAS.map((aba) => {
        const selecionada = aba.id === ativa;
        const Icone = ICONES[aba.id];
        return (
          <Link
            key={aba.id}
            href={`/minha-escala?aba=${aba.id}`}
            role="tab"
            aria-selected={selecionada}
            scroll={false}
            className={`tab whitespace-nowrap ${selecionada ? 'border-ink text-ink' : ''}`}
          >
            <Icone size={18} weight={selecionada ? 'fill' : 'regular'} aria-hidden="true" />
            <span>{aba.label}</span>
            {aba.id === 'escalas' && naoConfirmadas > 0 && (
              <span className="badge-soft tabular-nums" aria-label={`${naoConfirmadas} não confirmadas`}>
                {naoConfirmadas}
              </span>
            )}
            {aba.id === 'trocas' && trocasRecebidas > 0 && (
              <span className="badge-soft tabular-nums" aria-label={`${trocasRecebidas} pedidos recebidos`}>
                {trocasRecebidas}
              </span>
            )}
          </Link>
        );
      })}
    </ScrollTabs>
  );
}

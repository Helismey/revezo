'use client';

import React from 'react';
import Link from 'next/link';
import { WifiSlash } from '@/components/Icons';
import { Logo } from '@/components/Logo';

export default function OfflinePage() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <div className="card w-full max-w-md p-6 text-center sm:p-8">
        <Logo type="full" variant="light" className="h-7 w-auto mx-auto mb-6" />
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-warning-soft">
          <WifiSlash size={32} className="text-warning-ink" aria-hidden="true" />
        </div>

        <h1 className="page-title">
          Você está sem conexão
        </h1>

        <p className="meta-text mb-6 mt-2">
          Não conseguimos carregar novos dados no momento. Mas se você já abriu sua escala antes, ela continua disponível na memória do seu aparelho.
        </p>

        <div className="flex flex-col gap-3">
          <Link
            href="/minha-escala"
            className="btn btn-primary w-full"
          >
            Ver Minha Escala Salva
          </Link>

          <button
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.reload();
              }
            }}
            className="btn btn-secondary w-full"
          >
            Tentar Reconectar
          </button>
        </div>
      </div>
    </div>
  );
}

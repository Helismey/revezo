'use client';

import React from 'react';
import Link from 'next/link';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center"
    >
      <div className="card w-full max-w-md space-y-4 p-8">
        <h1 className="page-title">
          Ocorreu um imprevisto ao carregar esta página
        </h1>
        <p className="meta-text leading-relaxed">
          Não foi possível concluir a operação no momento. Verifique sua conexão e tente novamente.
        </p>

        <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
          <button
            type="button"
            onClick={() => reset()}
            className="btn btn-primary w-full sm:w-auto"
          >
            Tentar novamente
          </button>
          <Link
            href="/"
            className="btn btn-secondary w-full sm:w-auto"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

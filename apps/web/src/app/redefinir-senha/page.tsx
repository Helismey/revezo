import React, { Suspense } from 'react';
import { RedefinirSenhaClient } from './RedefinirSenhaClient';

export default function RedefinirSenhaPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4">
          <div className="card w-full max-w-md p-8 text-center">
            <div className="mx-auto mb-4 h-8 w-8 rounded-full border-2 border-line border-t-ink motion-safe:animate-spin" />
            <p className="meta-text">Carregando...</p>
          </div>
        </div>
      }
    >
      <RedefinirSenhaClient />
    </Suspense>
  );
}

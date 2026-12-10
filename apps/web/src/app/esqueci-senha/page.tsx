'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertBanner } from '@/components/AlertBanner';
import { Key } from '@/components/Icons';

export default function EsqueciSenhaPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'sucesso' | 'erro' | 'advertencia' | 'info';
    message: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await res.json();

      if (!res.ok && res.status !== 200) {
        setFeedback({
          type: 'erro',
          message: data.error || 'Não foi possível solicitar a recuperação. Tente novamente.',
        });
        return;
      }

      setFeedback({
        type: 'sucesso',
        message: data.message || 'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      setEmail('');
    } catch {
      setFeedback({
        type: 'erro',
        message: 'Erro de conexão com o servidor. Verifique sua conexão e tente novamente.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="card w-full max-w-md p-8">
        <div className="text-center mb-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-surface-strong text-ink">
            <Key size={24} aria-hidden="true" />
          </div>
          <h1 className="page-title">Recuperar Senha</h1>
          <p className="meta-text mt-2 leading-relaxed">
            Informe seu e-mail cadastrado. Enviaremos um link de uso único válido por 30 minutos para você redefinir sua senha com segurança.
          </p>
        </div>

        {feedback && (
          <div className="mb-6 space-y-3">
            <AlertBanner type={feedback.type} message={feedback.message} />

          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="field-label" htmlFor="email">
              E-mail cadastrado
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              placeholder="seu.email@exemplo.com"
              disabled={loading}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary w-full"
          >
            {loading ? 'Processando envio...' : 'Enviar link de recuperação'}
          </button>
        </form>

        <div className="mt-6 text-center border-t border-line pt-4">
          <Link
            href="/login"
            className="text-sm font-medium text-ink underline underline-offset-2"
          >
            ← Voltar para o login
          </Link>
        </div>
      </div>
    </div>
  );
}

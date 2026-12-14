'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertBanner } from '@/components/AlertBanner';
import { FieldError, ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { Warning, Lock, Check, CaretLeft } from '@/components/Icons';

export function RedefinirSenhaClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [checking, setChecking] = useState(true);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const fb = useScopedFeedback();
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    async function verifyToken() {
      if (!token || token.trim().length < 32) {
        setTokenError('Link de redefinição inválido ou incompleto.');
        setChecking(false);
        return;
      }

      try {
        const res = await fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`);
        const data = await res.json();

        if (!res.ok || !data.valid) {
          setTokenError(data.error || 'Este link de redefinição não é válido ou já expirou.');
        } else {
          setUserName(data.userName || null);
        }
      } catch {
        setTokenError('Erro ao verificar validade do link. Tente novamente.');
      } finally {
        setChecking(false);
      }
    }

    verifyToken();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clearAll();
    setSuccess(null);

    if (password.length < 12) {
      fb.error(scopes.field('senha'), 'A nova senha deve ter no mínimo 12 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      fb.error(scopes.field('confirmar'), 'A confirmação de senha não confere com a nova senha digitada.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          newPassword: password,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        fb.error(scopes.page, data.error || 'Não foi possível redefinir a senha.');
        return;
      }

      setSuccess('Sua senha foi redefinida com sucesso. Redirecionando para o login...');
      setTimeout(() => {
        router.push('/login');
      }, 2500);
    } catch {
      fb.error(scopes.page, 'Erro de conexão ao redefinir sua senha. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="mx-auto mb-4 h-8 w-8 rounded-full border-2 border-line border-t-ink motion-safe:animate-spin" />
          <p className="meta-text">Validando link de segurança...</p>
        </div>
      </div>
    );
  }

  if (tokenError) {
    return (
      <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="card w-full max-w-md p-8 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
            <Warning size={24} aria-hidden="true" />
          </div>
          <div>
            <h1 className="section-title">Link Inválido ou Expirado</h1>
            <p className="meta-text mt-2 leading-relaxed">
              {tokenError}
            </p>
          </div>

          <div className="pt-2 space-y-2">
            <Link
              href="/esqueci-senha"
              className="btn btn-primary w-full"
            >
              Solicitar novo link de recuperação
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center btn btn-ghost btn-sm mt-1"
            >
              <CaretLeft size={14} aria-hidden="true" /> Voltar para o login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="card w-full max-w-md p-8">
        <div className="text-center mb-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-surface-strong text-ink">
            <Lock size={24} aria-hidden="true" />
          </div>
          <h1 className="page-title">Criar Nova Senha</h1>
          <p className="meta-text mt-1 leading-relaxed">
            {userName ? `Olá, ${userName}! ` : ''}Digite sua nova senha abaixo. Ela deve conter no mínimo 12 caracteres.
          </p>
        </div>

        <ScopedFeedback feedback={fb} scope={scopes.page} className="mb-6" />

        {success && (
          <div className="mb-6">
            <AlertBanner type="sucesso" message={success} />
          </div>
        )}

        {!success && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="field-label" htmlFor="password">
                Nova Senha (mínimo 12 caracteres)
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    fb.clear(scopes.field('senha'));
                    fb.clear(scopes.page);
                  }}
                  {...fb.fieldProps('senha')}
                  className="input pr-16"
                  placeholder="••••••••••••"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 flex min-h-[44px] -translate-y-1/2 items-center rounded-control px-3 text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                >
                  {showPassword ? 'Ocultar' : 'Exibir'}
                </button>
              </div>
              <div className="meta-text mt-1.5 flex items-center gap-1.5">
                {password.length >= 12 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-success-ink">
                    <Check size={14} className="text-success" aria-hidden="true" /> Mínimo atingido
                  </span>
                ) : (
                  <span>{password.length}/12 caracteres</span>
                )}
              </div>
              <FieldError feedback={fb} name="senha" />
            </div>

            <div>
              <label className="field-label" htmlFor="confirmPassword">
                Confirmar Nova Senha
              </label>
              <input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  fb.clear(scopes.field('confirmar'));
                  fb.clear(scopes.page);
                }}
                {...fb.fieldProps('confirmar')}
                className="input"
                placeholder="••••••••••••"
                disabled={loading}
              />
              <FieldError feedback={fb} name="confirmar" />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary w-full"
            >
              {loading ? 'Salvando nova senha...' : 'Salvar nova senha'}
            </button>
          </form>
        )}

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

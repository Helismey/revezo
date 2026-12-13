'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { Logo } from '@/components/Logo';
import { CircleNotch } from '@/components/Icons';
import { isCapacitorNative, setSecureToken } from '@/lib/capacitor-adapter';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawFrom = searchParams.get('from') || '/';
  const from = rawFrom.startsWith('/') && !rawFrom.startsWith('//') && !rawFrom.includes('\\') ? rawFrom : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [requiresMfa, setRequiresMfa] = useState(false);
  const fb = useScopedFeedback();
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(scopes.page);
    setLoading(true);

    try {
      const payload: { email: string; password: string; totpCode?: string } = {
        email: email.trim(),
        password,
      };
      if (totpCode.trim()) {
        payload.totpCode = totpCode.trim();
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.requiresMfa) {
          setRequiresMfa(true);
        }
        fb.error(scopes.page, data.error || 'Não foi possível entrar. Verifique os dados.');
        return;
      }

      if (data.token && isCapacitorNative()) {
        try {
          await setSecureToken(data.token);
        } catch {
          // Ignora falha de gravação segura em fallback
        }
      }

      router.push(from);
      router.refresh();
    } catch {
      fb.error(scopes.page, 'Erro de conexão. Tente novamente em instantes.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="card w-full max-w-md p-8">
        <div className="text-center mb-8">
          <Logo type="icon" variant="light" className="mx-auto mb-4 h-14 w-auto" />
          <h1 className="page-title">Entrar no Revezo</h1>
          <p className="meta-text mt-1">Acesse suas escalas e compromissos</p>
        </div>

        <ScopedFeedback feedback={fb} scope={scopes.page} className="mb-6" />

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="field-label" htmlFor="email">
              E-mail
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                fb.clear(scopes.page);
              }}
              className="input"
              placeholder="seu.email@exemplo.com"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="field-label mb-0!" htmlFor="password">
                Senha
              </label>
              <Link
                href="/esqueci-senha"
                className="text-xs text-ink font-medium underline underline-offset-2"
              >
                Esqueceu sua senha?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                fb.clear(scopes.page);
              }}
              className="input"
              placeholder="••••••••••••"
            />
          </div>

          {requiresMfa && (
            <div className="panel-soft space-y-3 p-4">
              <div className="flex items-center justify-between">
                <label className="field-label mb-0!" htmlFor="totp">
                  {useRecoveryCode ? 'Código de recuperação' : 'Código de verificação (2FA)'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setUseRecoveryCode(!useRecoveryCode);
                    setTotpCode('');
                  }}
                  className="text-sm font-medium text-ink underline underline-offset-2"
                >
                  {useRecoveryCode ? 'Usar aplicativo autenticador' : 'Usar código de recuperação'}
                </button>
              </div>

              {useRecoveryCode ? (
                <div>
                  <input
                    id="totp"
                    type="text"
                    maxLength={10}
                    value={totpCode}
                    onChange={(e) => {
                      setTotpCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      fb.clear(scopes.page);
                    }}
                    className="input text-center font-mono text-lg tabular-nums"
                    placeholder="10 DIGITOS"
                    autoFocus
                  />
                  <span className="meta-text mt-1.5 block leading-relaxed">
                    Digite um dos seus códigos de recuperação gerados na ativação. Cada código pode ser usado uma única vez.
                  </span>
                </div>
              ) : (
                <div>
                  <input
                    id="totp"
                    type="text"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => {
                      setTotpCode(e.target.value.replace(/\D/g, ''));
                      fb.clear(scopes.page);
                    }}
                    className="input text-center font-mono text-xl tabular-nums"
                    placeholder="123456"
                    autoFocus
                  />
                  <span className="meta-text mt-1.5 block leading-relaxed">
                    Abra seu aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password, etc.) e digite o código de 6 dígitos.
                  </span>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary w-full"
          >
            {loading && <CircleNotch size={20} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {loading ? 'Entrando...' : 'Entrar'}
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-line text-center">
          <p className="meta-text">
            Ainda não tem cadastro?{' '}
            <Link href="/cadastro" className="font-medium text-ink underline underline-offset-2">
              Cadastre-se como voluntário
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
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
      <LoginForm />
    </Suspense>
  );
}

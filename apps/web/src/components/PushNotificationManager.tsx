'use client';

import React, { useState, useEffect } from 'react';
import { Bell } from '@/components/Icons';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { friendlyApiError } from '@/lib/api-error';
import { isCapacitorNative } from '@/lib/capacitor-adapter';
import { registerNativePush } from '@/lib/capacitor-push';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushNotificationManager() {
  const [isSupported, setIsSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isIosPromptNeeded, setIsIosPromptNeeded] = useState(false);
  const fb = useScopedFeedback();
  const scope = scopes.item('push');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Detecta se é dispositivo iOS fora do modo PWA standalone
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as any).standalone === true;

    if (isIOS && !isStandalone && !isCapacitorNative()) {
      setIsIosPromptNeeded(true);
    }

    if (isCapacitorNative()) {
      setIsSupported(true);
    } else if ('serviceWorker' in navigator && 'PushManager' in window) {
      setIsSupported(true);
      checkCurrentSubscription();
    }
  }, []);

  async function checkCurrentSubscription() {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        setIsSubscribed(!!sub);
      }
    } catch {
      // Falha silenciosa de leitura de permissão
    }
  }

  async function handleSubscribe() {
    setLoading(true);
    fb.clear(scope);

    if (isCapacitorNative()) {
      try {
        const result = await registerNativePush({
          onTokenReceived: () => {
            setIsSubscribed(true);
            fb.success(scope, 'Notificações ativadas no seu aplicativo móvel. Você receberá alertas diretamente neste celular.');
          },
        });

        if (!result.success) {
          fb.error(scope, friendlyApiError(undefined, result.error, 'Não foi possível ativar notificações no aplicativo.'));
        } else {
          setIsSubscribed(true);
          fb.success(scope, 'Notificações ativadas no seu aplicativo móvel. Você receberá alertas diretamente neste celular.');
        }
      } catch {
        fb.error(scope, 'Falha ao ativar notificações no app. Tente de novo em instantes.');
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      if (Notification.permission === 'denied') {
        fb.warning(scope, 'As notificações estão bloqueadas neste aparelho. Fique tranquilo(a): você continuará recebendo avisos de escala e lembretes normalmente por e-mail ou WhatsApp.');
        setLoading(false);
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        fb.warning(scope, 'Você não autorizou as notificações neste aparelho. Lembretes e escalas continuarão sendo enviados pelo e-mail cadastrado ou WhatsApp.');
        setLoading(false);
        return;
      }

      // Garante o registro do Service Worker
      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = await navigator.serviceWorker.register('/sw.js');
      }

      // Busca a chave pública VAPID do servidor
      const keyRes = await fetch('/api/push/public-key');
      const keyData = await keyRes.json();

      if (!keyRes.ok || !keyData.success) {
        fb.error(scope, friendlyApiError(keyRes.status, keyData.error, 'Não foi possível obter as credenciais de notificação do servidor.'));
        setLoading(false);
        return;
      }

      if (!keyData.publicKey) {
        fb.warning(scope, 'O servidor está em modo de simulação (chaves VAPID não configuradas). As notificações funcionarão internamente.');
        setLoading(false);
        return;
      }

      const convertedVapidKey = urlBase64ToUint8Array(keyData.publicKey);
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey as unknown as BufferSource,
      });

      // Salva no banco de dados da aplicação
      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });

      const subData = await subRes.json();

      if (!subRes.ok || !subData.success) {
        fb.error(scope, friendlyApiError(subRes.status, subData.error, 'Erro ao registrar dispositivo no servidor.'));
        setLoading(false);
        return;
      }

      setIsSubscribed(true);
      fb.success(scope, 'Notificações ativadas com sucesso. Você receberá alertas diretamente neste celular.');
    } catch {
      // A exceção do navegador (ex.: "Registration failed") é técnica e em inglês: não vai à tela.
      fb.error(scope, 'Não foi possível ativar as notificações neste aparelho. Tente de novo em instantes.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUnsubscribe() {
    setLoading(true);
    fb.clear(scope);

    if (isCapacitorNative()) {
      setIsSubscribed(false);
      fb.success(scope, 'Notificações push desativadas neste aplicativo.');
      setLoading(false);
      return;
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe();

          const res = await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint }),
          });
          if (!res.ok) {
            // O aparelho já deixou de receber; só o registro no servidor ficou pendente.
            setIsSubscribed(false);
            fb.warning(
              scope,
              'Notificações desativadas neste aparelho, mas o servidor não confirmou a remoção. Se continuar recebendo avisos, tente de novo.',
            );
            return;
          }
        }
      }

      setIsSubscribed(false);
      fb.success(scope, 'Notificações push desativadas neste aparelho.');
    } catch {
      fb.error(scope, 'Não foi possível desativar as notificações neste aparelho. Tente de novo em instantes.');
    } finally {
      setLoading(false);
    }
  }

  if (!isSupported) {
    return (
      <div className="panel-soft p-4 text-sm text-ink-muted">
        Este navegador ou dispositivo não possui suporte a notificações push nativas.
      </div>
    );
  }

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h5 className="flex items-center gap-2 text-base font-medium text-ink">
            <Bell size={18} className="shrink-0 text-ink" aria-hidden="true" /> Notificações Push neste Aparelho
          </h5>
          <p className="meta-text mt-0.5">
            {isSubscribed
              ? 'Este celular/navegador está configurado para receber avisos imediatos de escala.'
              : 'Receba alertas sonoros e na tela de bloqueio quando você for escalado(a) ou houver trocas.'}
          </p>
        </div>

        <div>
          {isSubscribed ? (
            <button
              type="button"
              onClick={handleUnsubscribe}
              disabled={loading}
              className="btn btn-secondary btn-sm"
            >
              {loading ? 'Atualizando...' : 'Desativar neste aparelho'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubscribe}
              disabled={loading}
              className="btn btn-primary btn-sm"
            >
              {loading ? 'Ativando...' : 'Ativar notificações neste celular'}
            </button>
          )}
        </div>
      </div>

      {isIosPromptNeeded && (
        <div className="panel-soft space-y-1 p-4 text-sm text-ink-muted">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            Usuários de iPhone / iPad (iOS):
          </p>
          <p>
            No iPhone, as notificações push exigem que o aplicativo esteja instalado na Tela de Início.
            Para ativar: toque no botão <strong>Compartilhar</strong> do Safari e escolha <strong>"Adicionar à Tela de Início"</strong>.
          </p>
        </div>
      )}

      <ScopedFeedback feedback={fb} scope={scope} />
    </div>
  );
}

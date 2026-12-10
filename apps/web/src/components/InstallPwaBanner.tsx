'use client';

import React, { useEffect, useState } from 'react';
import { Phone, X } from '@/components/Icons';
import { Logo } from '@/components/Logo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPwaBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Verifica se já está em modo PWA (standalone)
    const isInStandaloneMode =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in window.navigator && (window.navigator as any).standalone === true);

    setIsStandalone(isInStandaloneMode);

    // Detecta iOS
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIos(isIosDevice);

    // Captura evento de instalação do Chrome/Android
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  if (isStandalone || dismissed) {
    return null;
  }

  // Se tiver prompt do Chrome/Android
  if (deferredPrompt) {
    return (
      <div className="card mb-4 flex items-center justify-between gap-3 p-4 text-sm">
        <div className="flex items-center gap-2.5">
          <Logo type="icon" variant="light" className="h-7 w-auto shrink-0" />
          <div>
            <p className="font-medium text-ink">Instalar aplicativo</p>
            <p className="meta-text">Acesse suas escalas mais rápido direto da sua tela inicial.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setDismissed(true)}
            className="btn btn-ghost btn-sm"
          >
            Depois
          </button>
          <button
            onClick={async () => {
              await deferredPrompt.prompt();
              const choice = await deferredPrompt.userChoice;
              if (choice.outcome === 'accepted') {
                setDeferredPrompt(null);
              }
            }}
            className="btn btn-primary btn-sm"
          >
            Instalar
          </button>
        </div>
      </div>
    );
  }

  // Dica para iOS Safari
  if (isIos) {
    return (
      <div className="card mb-4 flex items-start justify-between gap-3 p-4 text-sm text-ink">
        <div className="flex items-start gap-2">
          <Phone size={20} className="mt-0.5 shrink-0 text-ink" aria-hidden="true" />
          <div>
            <p className="font-medium">Instale no iPhone</p>
            <p className="meta-text mt-0.5">
              Toque no botão de <strong>Compartilhar</strong> (ícone do quadrado com seta) e escolha <strong>&quot;Adicionar à Tela de Início&quot;</strong>.
            </p>
          </div>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="btn-icon shrink-0"
          aria-label="Fechar dica"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return null;
}

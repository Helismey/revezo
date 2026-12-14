'use client';

import React, { useRef, useState } from 'react';
import { Check, CircleNotch, Warning } from './Icons';
import { ScopedFeedback, scopes, useScopedFeedback } from './feedback';
import { buildDeclineReason, isUrgentDecline } from '@/lib/decline-reason';

type ActionResult = { ok: true } | { ok: false; error: string };
type AssignmentAction = (formData: FormData) => Promise<ActionResult>;

interface AssignmentCardActionsProps {
  assignmentId: string;
  status: 'PENDING' | 'CONFIRMED';
  /** Início do culto (ISO), para o aviso de urgência (<24 h). */
  startsAt: string;
  /** Server actions que devolvem resultado (ver assignment-actions.ts). O ator vem sempre da sessão. */
  confirmAction: AssignmentAction;
  declineAction: AssignmentAction;
  /** Linha da lista (botões pequenos, textos curtos). */
  compact?: boolean;
  /** Oferece "Desmarcar". Padrão: sim. */
  canDecline?: boolean;
}

/**
 * Ações do voluntário sobre a PRÓPRIA escala, dentro do cartão: confirmar presença (1 clique) e
 * desmarcar (2 cliques: "Desmarcar" abre a confirmação no próprio cartão, "Confirmar desmarcação"
 * conclui). O motivo é opcional; sem ele vale o texto padrão. Erro de qualquer ação aparece no
 * cartão (escopo `item:<id>`), com "Tentar de novo". A segurança é do servidor: a action valida o
 * dono da escala; aqui só há apresentação.
 */
export function AssignmentCardActions({
  assignmentId,
  status,
  startsAt,
  confirmAction,
  declineAction,
  compact = false,
  canDecline = true,
}: AssignmentCardActionsProps) {
  const fb = useScopedFeedback();
  const scope = scopes.item(assignmentId);
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const urgent = confirmingDecline && isUrgentDecline(startsAt);
  const sm = compact ? ' btn-sm' : '';

  const formFor = (extra?: Record<string, string>) => {
    const fd = new FormData();
    fd.set('assignmentId', assignmentId);
    for (const [k, v] of Object.entries(extra ?? {})) fd.set(k, v);
    return fd;
  };

  const run = async (kind: 'confirm' | 'decline', action: AssignmentAction, extra?: Record<string, string>) => {
    // A trava de "ocupado" fica DENTRO da ação: o "Tentar de novo" repete esta mesma função e,
    // assim, também desabilita os botões enquanto reenvia (e o hook ignora repetição em paralelo).
    await fb.run(
      scope,
      async () => {
        setBusy(kind);
        try {
          const result = await action(formFor(extra));
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        } finally {
          setBusy(null);
        }
      },
      {
        retryable: true,
        fallbackError:
          kind === 'confirm' ? 'Não foi possível confirmar sua presença.' : 'Não foi possível desmarcar da escala.',
      },
    );
  };

  const openDecline = () => {
    fb.clear(scope);
    setConfirmingDecline(true);
    // O foco vai para o motivo: quem usa teclado ou leitor de tela cai direto na confirmação.
    setTimeout(() => reasonRef.current?.focus(), 0);
  };

  const cancelDecline = () => {
    fb.clear(scope);
    setConfirmingDecline(false);
    setReason('');
  };

  const submitDecline = () => run('decline', declineAction, { reason: buildDeclineReason(reason, startsAt) });

  return (
    <div className={compact ? 'flex flex-col items-end gap-2' : 'flex flex-col gap-3 md:items-end'}>
      {confirmingDecline ? (
        <div
          role="group"
          aria-label="Confirmar desmarcação"
          className="w-full space-y-3 rounded-surface bg-surface-soft p-4 md:max-w-sm"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && busy === null) cancelDecline();
          }}
        >
          <p className="text-sm font-medium text-ink">Confirmar desmarcação?</p>
          {urgent && (
            <div className="flex items-start gap-2 rounded-surface bg-warning-soft p-3 text-sm text-warning-ink">
              <Warning size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p>Este culto acontece em menos de 24 horas. A liderança será acionada para buscar um substituto.</p>
            </div>
          )}
          <div>
            <label htmlFor={`motivo-${assignmentId}`} className="field-label">
              Motivo (opcional)
            </label>
            <input
              id={`motivo-${assignmentId}`}
              ref={reasonRef}
              type="text"
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: viagem, saúde da família"
              className="input"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={submitDecline}
              disabled={busy !== null}
              aria-busy={busy === 'decline'}
              className={`btn btn-danger${sm}`}
            >
              {busy === 'decline' ? (
                <span className="inline-flex items-center gap-2">
                  <CircleNotch size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Desmarcando...
                </span>
              ) : (
                'Confirmar desmarcação'
              )}
            </button>
            <button type="button" onClick={cancelDecline} disabled={busy !== null} className={`btn btn-secondary${sm}`}>
              Voltar
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          {status === 'PENDING' ? (
            <button
              type="button"
              onClick={() => run('confirm', confirmAction)}
              disabled={busy !== null}
              aria-busy={busy === 'confirm'}
              className={`btn btn-primary${sm}`}
            >
              {busy === 'confirm' ? (
                <span className="inline-flex items-center gap-2">
                  <CircleNotch size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Confirmando...
                </span>
              ) : compact ? (
                'Confirmar'
              ) : (
                <>
                  <Check size={16} aria-hidden="true" /> Confirmar presença
                </>
              )}
            </button>
          ) : (
            <span className="badge-soft bg-success-soft text-success-ink">
              <Check size={14} aria-hidden="true" /> {compact ? 'Confirmado' : 'Presença confirmada'}
            </span>
          )}
          {canDecline && (
            <button type="button" onClick={openDecline} disabled={busy !== null} className={`btn btn-secondary${sm}`}>
              Desmarcar
            </button>
          )}
        </div>
      )}
      <ScopedFeedback feedback={fb} scope={scope} className="w-full md:max-w-sm" />
    </div>
  );
}

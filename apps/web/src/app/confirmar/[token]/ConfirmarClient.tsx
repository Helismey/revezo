'use client';

import React, { useState } from 'react';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { apiFailure, messageFromError } from '@/lib/api-error';
import Link from 'next/link';
import { Warning, CheckCircle, HandsPraying, Check } from '@/components/Icons';

interface ConfirmationData {
  token: string;
  assignmentId: string;
  status: 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'SUBSTITUTED';
  declinedReason: string | null;
  memberFirstName: string;
  memberFullName: string;
  programTitle: string;
  departmentName: string;
  functionName: string;
  startsAt: string;
  endsAt: string;
  expiresAt: string;
}

interface ChurchInfo {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
}

interface Props {
  initialData?: ConfirmationData | null;
  error?: string | null;
  church: ChurchInfo;
}

const CONFIRM_SCOPE = scopes.item('confirmar');
const DECLINE_SCOPE = scopes.modal('desmarcar');

export default function ConfirmarClient({ initialData, error: initialError, church }: Props) {
  const [data, setData] = useState<ConfirmationData | null>(initialData || null);
  // Link inválido/expirado vem do servidor e não é uma mensagem de ação.
  const error = initialError || null;
  const fb = useScopedFeedback();
  const [loading, setLoading] = useState(false);
  const [showDeclineForm, setShowDeclineForm] = useState(false);
  const [selectedReason, setSelectedReason] = useState('Imprevisto pessoal ou de saúde');
  const [customReason, setCustomReason] = useState('');
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'declined';
    message: string;
  } | null>(
    data?.status === 'CONFIRMED'
      ? {
          type: 'success',
          message: 'Sua presença já está confirmada. Agradecemos por sua dedicação.',
        }
      : data?.status === 'DECLINED'
      ? {
          type: 'declined',
          message: 'Você avisou que não poderá comparecer. A equipe já foi informada.',
        }
      : null
  );

  const startsAt = data ? new Date(data.startsAt) : null;
  const endsAt = data ? new Date(data.endsAt) : null;

  async function handleConfirm() {
    if (!data) return;
    setLoading(true);
    fb.clear(CONFIRM_SCOPE);

    try {
      const res = await fetch(`/api/confirmar/${data.token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CONFIRM' }),
      });

      const resData = await res.json().catch(() => null);
      if (!res.ok || !resData?.success) {
        throw apiFailure(res, resData, 'Não foi possível confirmar sua presença.');
      }

      setData((prev) => (prev ? { ...prev, status: 'CONFIRMED' } : null));
      setActionFeedback({
        type: 'success',
        message: 'Presença confirmada com sucesso. Que Deus abençoe seu ministério.',
      });
      setShowDeclineForm(false);
    } catch (err: unknown) {
      fb.error(CONFIRM_SCOPE, messageFromError(err, 'Erro de conexão ao confirmar sua presença. Verifique sua internet e tente de novo.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleDecline(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setLoading(true);
    fb.clear(DECLINE_SCOPE);

    const finalReason = customReason.trim()
      ? `${selectedReason}: ${customReason.trim()}`
      : selectedReason;

    try {
      const res = await fetch(`/api/confirmar/${data.token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DECLINE',
          reason: finalReason,
        }),
      });

      const resData = await res.json().catch(() => null);
      if (!res.ok || !resData?.success) {
        throw apiFailure(res, resData, 'Não foi possível registrar seu aviso.');
      }

      setData((prev) =>
        prev ? { ...prev, status: 'DECLINED', declinedReason: finalReason } : null
      );
      setActionFeedback({
        type: 'declined',
        message: 'Agradecemos por nos avisar com antecedência. O gestor da sua equipe foi notificado.',
      });
      setShowDeclineForm(false);
    } catch (err: unknown) {
      fb.error(DECLINE_SCOPE, messageFromError(err, 'Erro de conexão ao enviar seu aviso. Verifique sua internet e tente de novo.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-8 sm:px-6">
      <div className="w-full max-w-md space-y-6">
        {/* Cabeçalho com logo e nome da igreja */}
        <div className="space-y-2 text-center">
          {church.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={church.logoUrl}
              alt={church.name}
              className="mx-auto h-14 w-auto object-contain"
            />
          ) : (
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary text-xl font-semibold text-on-primary">
              {church.name.charAt(0)}
            </div>
          )}
          <h2 className="meta-text font-medium">{church.name}</h2>
        </div>

        {/* Cartão principal */}
        <div className="card space-y-6 p-6 sm:p-8">
          {error && !data ? (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger-ink">
                <Warning size={24} />
              </div>
              <div className="space-y-1">
                <h3 className="section-title">Link indisponível</h3>
                <p className="meta-text">{error}</p>
              </div>
              <p className="meta-text leading-relaxed">
                Links de confirmação são de uso único e expiram após um período ou quando a escala
                já foi encerrada.
              </p>
              <div className="pt-2">
                <Link href="/login" className="btn btn-primary">
                  Entrar no sistema
                </Link>
              </div>
            </div>
          ) : data && startsAt && endsAt ? (
            <>
              {/* Saudação */}
              <div className="space-y-1 border-b border-line-soft pb-4">
                <span className="meta-text font-medium text-ink">Escala de Voluntariado</span>
                <h1 className="page-title">Olá, {data.memberFirstName}</h1>
                <p className="meta-text">Você foi escalado(a) para servir na nossa igreja.</p>
              </div>

              {/* Detalhes da escala */}
              <div className="panel-soft space-y-3 p-4">
                <div>
                  <span className="meta-text block font-medium">Culto / Evento</span>
                  <span className="text-lg font-semibold text-ink">{data.programTitle}</span>
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-line-soft pt-3 sm:grid-cols-2">
                  <div>
                    <span className="meta-text block font-medium">Ministério</span>
                    <span className="text-sm font-medium text-ink">{data.departmentName}</span>
                  </div>
                  <div>
                    <span className="meta-text block font-medium">Função</span>
                    <span className="text-sm font-medium text-ink">{data.functionName}</span>
                  </div>
                </div>

                <div className="border-t border-line-soft pt-3">
                  <span className="meta-text block font-medium">Data e Horário</span>
                  <p className="text-sm font-medium text-ink">
                    {startsAt.toLocaleDateString('pt-BR', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                    })}
                  </p>
                  <p className="meta-text mt-0.5 tabular-nums">
                    {startsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}{' '}
                    às{' '}
                    {endsAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>

              {/* Feedback pós-ação */}
              {actionFeedback && (
                <div
                  className={`rounded-control p-4 text-sm font-medium ${
                    actionFeedback.type === 'success'
                      ? 'bg-success-soft text-success-ink'
                      : 'bg-warning-soft text-warning-ink'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {actionFeedback.type === 'success' ? (
                      <CheckCircle size={20} className="shrink-0" />
                    ) : (
                      <HandsPraying size={20} className="shrink-0" />
                    )}
                    <span>{actionFeedback.message}</span>
                  </div>
                </div>
              )}

              <ScopedFeedback feedback={fb} scope={CONFIRM_SCOPE} />

              {/* Botões de ação para escala pendente ou mudança de status */}
              {!showDeclineForm && (
                <div className="space-y-3 pt-2">
                  {data.status !== 'CONFIRMED' && (
                    <button
                      type="button"
                      onClick={handleConfirm}
                      disabled={loading}
                      className="btn btn-primary w-full"
                    >
                      {loading ? (
                        <span>Salvando...</span>
                      ) : (
                        <>
                          <Check size={20} />
                          <span>Confirmar presença</span>
                        </>
                      )}
                    </button>
                  )}

                  {data.status !== 'DECLINED' && (
                    <button
                      type="button"
                      onClick={() => {
                        fb.clear(CONFIRM_SCOPE);
                        setShowDeclineForm(true);
                      }}
                      disabled={loading}
                      className="btn btn-secondary w-full"
                    >
                      {data.status === 'CONFIRMED'
                        ? 'Surgiu um imprevisto? Desmarcar'
                        : 'Não poderei ir (Avisar imprevisto)'}
                    </button>
                  )}
                </div>
              )}

              {/* Formulário de justificativa / desmarcação */}
              {showDeclineForm && (
                <form onSubmit={handleDecline} className="space-y-4 border-t border-line-soft pt-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-ink">
                      Sentiremos sua falta. Pode nos contar o motivo?
                    </h3>
                    <p className="meta-text">
                      Isso ajuda o gestor a reorganizar a equipe e encontrar um substituto.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {[
                      'Imprevisto pessoal ou de saúde',
                      'Viagem ou compromisso familiar',
                      'Trabalho ou estudos',
                      'Outro motivo',
                    ].map((reason) => (
                      <label
                        key={reason}
                        className={`flex min-h-touch cursor-pointer items-center gap-3 rounded-control border p-3 text-sm transition-colors ${
                          selectedReason === reason
                            ? 'border-ink bg-surface-soft font-medium text-ink'
                            : 'border-line text-ink-muted hover:bg-surface-soft'
                        }`}
                      >
                        <input
                          type="radio"
                          name="reason"
                          value={reason}
                          checked={selectedReason === reason}
                          onChange={(e) => setSelectedReason(e.target.value)}
                          className="h-5 w-5 accent-primary"
                        />
                        <span>{reason}</span>
                      </label>
                    ))}
                  </div>

                  {selectedReason === 'Outro motivo' && (
                    <textarea
                      aria-label="Detalhes adicionais do motivo"
                      value={customReason}
                      onChange={(e) => setCustomReason(e.target.value)}
                      placeholder="Detalhes adicionais (opcional)"
                      maxLength={150}
                      rows={2}
                      className="input resize-none"
                    />
                  )}

                  <ScopedFeedback feedback={fb} scope={DECLINE_SCOPE} />

                  <div className="flex items-center gap-3 pt-2">
                    <button type="submit" disabled={loading} className="btn btn-danger flex-1">
                      {loading ? 'Enviando...' : 'Confirmar desmarcação'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        fb.clearModal('desmarcar');
                        setShowDeclineForm(false);
                      }}
                      disabled={loading}
                      className="btn btn-secondary"
                    >
                      Voltar
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : null}
        </div>

        {/* Rodapé institucional */}
        <div className="meta-text space-y-1 text-center">
          <p>Sistema Revezo • Seguro e confidencial</p>
          <p>Dúvidas? Entre em contato com a liderança da sua congregação.</p>
        </div>
      </div>
    </div>
  );
}

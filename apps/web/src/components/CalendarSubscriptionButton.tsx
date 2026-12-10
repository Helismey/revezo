'use client';

import React, { useState } from 'react';
import { Calendar, X, Copy, Check, CalendarBlank } from '@/components/Icons';

export function CalendarSubscriptionButton() {
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [calendarLinks, setCalendarLinks] = useState<{ icsUrl: string; webcalUrl: string } | null>(null);
  const [copiedWebcal, setCopiedWebcal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenModal = async () => {
    setModalOpen(true);
    setError(null);
    if (calendarLinks) return;

    setLoading(true);
    try {
      const res = await fetch('/api/calendario/token', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Não foi possível gerar o link de calendário.');
        return;
      }
      setCalendarLinks({
        icsUrl: data.icsUrl,
        webcalUrl: data.webcalUrl,
      });
    } catch {
      setError('Erro de comunicação ao gerar o link de calendário.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyWebcal = async () => {
    if (!calendarLinks) return;
    try {
      await navigator.clipboard.writeText(calendarLinks.webcalUrl);
      setCopiedWebcal(true);
      setTimeout(() => setCopiedWebcal(false), 3000);
    } catch {
      // Fallback
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpenModal}
        className="btn btn-secondary btn-sm"
      >
        <Calendar size={18} />
        <span>Sincronizar com Calendário</span>
      </button>

      {modalOpen && (
        <div className="scrim">
          <div role="dialog" aria-modal="true" aria-labelledby="calendar-sync-title" className="menu-panel w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Calendar size={20} className="flex-shrink-0 text-ink" />
                <h3 id="calendar-sync-title" className="section-title text-lg">
                  Sincronizar Escalas com o Calendário
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-icon"
                aria-label="Fechar modal"
              >
                <X size={20} />
              </button>
            </div>

            {loading ? (
              <p className="meta-text py-6 text-center">Gerando seu link seguro de assinatura...</p>
            ) : error ? (
              <p role="alert" className="field-error py-4 text-center">{error}</p>
            ) : (
              calendarLinks && (
                <div className="space-y-4">
                  <p className="meta-text leading-relaxed">
                    Adicione suas escalas ao <strong className="font-medium">Google Agenda</strong>, <strong className="font-medium">Apple Calendar</strong> ou <strong className="font-medium">Outlook</strong>. Os cultos e horários serão atualizados automaticamente no seu celular.
                  </p>

                  <div className="panel-soft space-y-2 p-4">
                    <span className="block text-sm font-medium text-ink">
                      Link de Assinatura Automática (Recomendado)
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        aria-label="Link de assinatura do calendário"
                        value={calendarLinks.webcalUrl}
                        className="input min-w-0 flex-1 select-all py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleCopyWebcal}
                        className="btn btn-primary btn-sm whitespace-nowrap"
                      >
                        {copiedWebcal ? (
                          <>
                            <Check size={14} weight="bold" /> Copiado
                          </>
                        ) : (
                          <>
                            <Copy size={14} /> Copiar
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-line pt-4">
                    <span className="block text-sm font-medium text-ink">
                      Ou baixe o arquivo avulso:
                    </span>
                    <a
                      href={calendarLinks.icsUrl}
                      download="escala.ics"
                      className="btn btn-secondary btn-sm"
                    >
                      <CalendarBlank size={16} />
                      <span>Baixar arquivo .ics</span>
                    </a>
                  </div>

                  <div className="panel-soft meta-text space-y-1 p-4">
                    <p className="font-medium text-ink">Como assinar no celular:</p>
                    <p>• <strong className="font-medium">iPhone (Apple Calendar):</strong> Abra o app Calendário &gt; Contas &gt; Adicionar Assinatura de Calendário e cole o link.</p>
                    <p>• <strong className="font-medium">Android / Google Agenda:</strong> Acesse calendar.google.com no computador &gt; Outros calendários (+) &gt; Do URL e cole o link copiado.</p>
                  </div>
                </div>
              )
            )}

            <div className="flex justify-end border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn btn-secondary btn-sm"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, Copy, Check, CalendarBlank } from '@/components/Icons';
import { Modal } from '@/components/Modal';
import { friendlyApiError } from '@/lib/api-error';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';

const MODAL_ID = 'calendario';

export function CalendarSubscriptionButton() {
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [calendarLinks, setCalendarLinks] = useState<{ icsUrl: string; webcalUrl: string } | null>(null);
  const [copiedWebcal, setCopiedWebcal] = useState(false);
  const fb = useScopedFeedback();
  const scope = scopes.modal(MODAL_ID);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const loadLinks = async () => {
    fb.clear(scope);
    setLoading(true);
    try {
      const res = await fetch('/api/calendario/token', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        fb.error(scope, friendlyApiError(res.status, data?.error, 'Não foi possível gerar o link de calendário.'), {
          retry: () => void loadLinks(),
        });
        return;
      }
      setCalendarLinks({
        icsUrl: data.icsUrl,
        webcalUrl: data.webcalUrl,
      });
    } catch {
      fb.error(scope, 'Erro de comunicação ao gerar o link de calendário. Verifique sua internet.', {
        retry: () => void loadLinks(),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOpenModal = async () => {
    setModalOpen(true);
    fb.clearModal(MODAL_ID);
    if (calendarLinks) return;
    await loadLinks();
  };

  // Ao fechar, o erro e o "Copiado" não podem voltar na próxima abertura.
  const closeModal = useCallback(() => {
    setModalOpen(false);
    setCopiedWebcal(false);
    fb.clearModal(MODAL_ID);
  }, [fb]);

  const handleCopyWebcal = async () => {
    if (!calendarLinks) return;
    fb.clearModal(MODAL_ID);
    try {
      await navigator.clipboard.writeText(calendarLinks.webcalUrl);
      setCopiedWebcal(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedWebcal(false), 3000);
    } catch {
      setCopiedWebcal(false);
      fb.error(scope, 'Não foi possível copiar automaticamente. Selecione o link no campo acima e copie manualmente.');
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

      <Modal isOpen={modalOpen} onClose={closeModal} title="Sincronizar Escalas com o Calendário">
        <div className="space-y-4">
            <ScopedFeedback feedback={fb} scope={scope} />

            {loading ? (
              <p className="meta-text py-6 text-center">Gerando seu link seguro de assinatura...</p>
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
                onClick={closeModal}
                className="btn btn-secondary btn-sm"
              >
                Fechar
              </button>
            </div>
        </div>
      </Modal>
    </>
  );
}

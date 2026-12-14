'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { runRemindersNowAction } from './actions';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { useConfirm } from '@/components/Modal';
import { EnvelopeSimple, Bell, WhatsappLogo, Phone, Sparkle } from '@/components/Icons';

interface NotificationLogItem {
  id: string;
  kind: string;
  channel: string;
  success: boolean;
  error?: string | null;
  sentAt: string;
  recipientName: string;
  recipientContact: string;
  slotDescription: string;
}

interface CanaisClientProps {
  initialFlags: Record<string, boolean>;
  recentLogs: NotificationLogItem[];
  activeUsers: { id: string; name: string; email: string; phonePrimary?: string | null }[];
}

const TEST_SCOPE = scopes.item('teste');
const CRON_SCOPE = scopes.item('cron');

export function CanaisClient({ initialFlags, recentLogs, activeUsers }: CanaisClientProps) {
  const { confirm, confirmDialog } = useConfirm();
  const router = useRouter();
  const [flags, setFlags] = useState<Record<string, boolean>>(initialFlags);
  const [savingFlag, setSavingFlag] = useState<string | null>(null);
  const fb = useScopedFeedback();

  // Formulário de Teste de Notificação
  const [testChannel, setTestChannel] = useState<'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS'>('EMAIL');
  const [testUserId, setTestUserId] = useState<string>(activeUsers[0]?.id || '');
  const [sendingTest, setSendingTest] = useState(false);

  // Disparo manual do cron de lembretes
  const [runningCron, setRunningCron] = useState(false);

  const handleToggleFlag = async (key: string, currentVal: boolean) => {
    setSavingFlag(key);
    const scope = scopes.item(key);
    fb.clear(scope);
    const newVal = !currentVal;

    try {
      const res = await fetch('/api/canais/flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, enabled: newVal }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(scope, data.error || 'Erro ao atualizar feature flag.');
        return;
      }

      setFlags((prev) => ({ ...prev, [key]: newVal }));
      fb.success(scope, `Recurso "${key}" ${newVal ? 'ativado' : 'desativado'} com sucesso.`);
    } catch {
      fb.error(scope, 'Erro de comunicação ao salvar configuração.');
    } finally {
      setSavingFlag(null);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testUserId) return;
    fb.clear(TEST_SCOPE);
    setSendingTest(true);

    try {
      const res = await fetch('/api/canais/testar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: testChannel, targetUserId: testUserId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(TEST_SCOPE, data.error || 'Falha ao disparar teste de notificação.');
        return;
      }

      fb.success(
        TEST_SCOPE,
        `Teste disparado com sucesso pelo canal ${testChannel}! Confira os detalhes no histórico abaixo.`,
      );
    } catch {
      fb.error(TEST_SCOPE, 'Erro de comunicação ao disparar teste.');
    } finally {
      setSendingTest(false);
    }
  };

  const handleRunRemindersCronNow = async () => {
    const ok = await confirm({
      title: 'Enviar lembretes',
      description: 'Deseja executar a verificação e o envio de lembretes agora?',
      confirmLabel: 'Executar agora',
      variant: 'primary',
    });
    if (!ok) return;
    fb.clear(CRON_SCOPE);
    setRunningCron(true);

    try {
      // Ação de servidor (S14): o CRON_SECRET fica no servidor; a permissão é revalidada lá.
      const data = await runRemindersNowAction();
      if (!data.success) {
        fb.error(CRON_SCOPE, data.error || 'Erro ao executar rotina de lembretes.');
        return;
      }

      fb.success(
        CRON_SCOPE,
        `Rotina concluída: ${data.processed} escalas verificadas (${data.successCount} enviadas, ${data.failureCount} falhas).`,
      );
      // Atualiza os dados do servidor (histórico de envios) sem recarregar a página: um reload
      // apagaria a mensagem de resultado que acabou de aparecer.
      router.refresh();
    } catch {
      fb.error(CRON_SCOPE, 'Erro ao acionar rotina de lembretes.');
    } finally {
      setRunningCron(false);
    }
  };

  const whatsappOn = flags['whatsapp_enabled'] ?? true;
  const smsOn = flags['sms_enabled'] ?? false;

  return (
    <div className="space-y-12">
      {confirmDialog}

      {/* Cartões de status dos canais e feature flags */}
      <section className="space-y-4">
        <h2 className="section-title">Status dos Canais e Controle de Recursos</h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* E-mail */}
          <div className="card space-y-3 p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <EnvelopeSimple size={24} className="shrink-0 text-ink" />
                <h3 className="text-base font-semibold text-ink">E-mail (Resend / SMTP)</h3>
              </div>
              <span className="badge-soft shrink-0">Canal Ativo</span>
            </div>
            <p className="meta-text leading-relaxed">
              Canal primário estável e gratuito. Utilizado como fallback padrão para voluntários com endereço de e-mail.
            </p>
          </div>

          {/* Web Push */}
          <div className="card space-y-3 p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Bell size={24} className="shrink-0 text-ink" />
                <h3 className="text-base font-semibold text-ink">Web Push (Navegador e PWA)</h3>
              </div>
              <span className="badge-soft shrink-0">Canal Ativo</span>
            </div>
            <p className="meta-text leading-relaxed">
              Notificações diretas na tela do celular para voluntários que autorizarem alertas no navegador ou no PWA.
            </p>
          </div>

          {/* WhatsApp */}
          <div className="card space-y-3 p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <WhatsappLogo size={24} className="shrink-0 text-ink" />
                <h3 className="text-base font-semibold text-ink">WhatsApp (Adaptador Plugável)</h3>
              </div>
              <button
                type="button"
                aria-pressed={whatsappOn}
                disabled={savingFlag === 'whatsapp_enabled'}
                onClick={() => handleToggleFlag('whatsapp_enabled', whatsappOn)}
                className={`btn btn-sm btn-pill shrink-0 ${whatsappOn ? 'btn-primary' : 'btn-secondary'}`}
              >
                {whatsappOn ? 'Habilitado' : 'Desabilitado'}
              </button>
            </div>
            <p className="meta-text leading-relaxed">
              Dispara mensagens formatadas com link direto de confirmação. Desative a flag a qualquer momento sem necessidade de novo deploy.
            </p>
            <ScopedFeedback feedback={fb} scope={scopes.item('whatsapp_enabled')} />
          </div>

          {/* SMS */}
          <div className="card space-y-3 p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Phone size={24} className="shrink-0 text-ink" />
                <h3 className="text-base font-semibold text-ink">SMS</h3>
              </div>
              <button
                type="button"
                aria-pressed={smsOn}
                disabled={savingFlag === 'sms_enabled'}
                onClick={() => handleToggleFlag('sms_enabled', flags['sms_enabled'] ?? false)}
                className={`btn btn-sm btn-pill shrink-0 ${smsOn ? 'btn-primary' : 'btn-secondary'}`}
              >
                {smsOn ? 'Habilitado' : 'Desabilitado'}
              </button>
            </div>
            <p className="meta-text leading-relaxed">
              Desativado por padrão conforme diretriz de custo zero do projeto (Regra 01). Ative apenas se contratar provedor de SMS dedicado.
            </p>
            <ScopedFeedback feedback={fb} scope={scopes.item('sms_enabled')} />
          </div>
        </div>
      </section>

      {/* Disparo manual de lembretes e teste de canais */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Acionador de cron */}
        <div className="card space-y-4 p-6">
          <h3 className="text-base font-semibold text-ink">Rotina Automática de Lembretes (D-7, D-2 e D-1)</h3>
          <p className="meta-text leading-relaxed">
            A rotina diária verifica todas as escalas que acontecem nos próximos dias e dispara os lembretes pendentes respeitando a idempotência.
          </p>

          <ScopedFeedback feedback={fb} scope={CRON_SCOPE} />

          <button
            type="button"
            disabled={runningCron}
            onClick={handleRunRemindersCronNow}
            className="btn btn-primary"
          >
            {runningCron ? (
              'Processando lembretes...'
            ) : (
              <>
                <Sparkle size={16} /> Executar rotina de lembretes agora
              </>
            )}
          </button>
        </div>

        {/* Formulário de teste de disparo */}
        <div className="card space-y-4 p-6">
          <h3 className="text-base font-semibold text-ink">Disparar Teste de Notificação</h3>
          <ScopedFeedback feedback={fb} scope={TEST_SCOPE} />
          <form onSubmit={handleSendTest} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="teste-canal" className="field-label">
                  Canal
                </label>
                <select
                  id="teste-canal"
                  value={testChannel}
                  onChange={(e) => setTestChannel(e.target.value as any)}
                  className="input"
                >
                  <option value="EMAIL">E-mail</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="PUSH">Web Push</option>
                  <option value="SMS">SMS</option>
                </select>
              </div>

              <div>
                <label htmlFor="teste-destinatario" className="field-label">
                  Destinatário de Teste
                </label>
                <select
                  id="teste-destinatario"
                  value={testUserId}
                  onChange={(e) => setTestUserId(e.target.value)}
                  className="input"
                >
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button type="submit" disabled={sendingTest} className="btn btn-secondary">
              {sendingTest ? 'Enviando teste...' : 'Enviar mensagem de teste'}
            </button>
          </form>
        </div>
      </div>

      {/* Histórico recente de entregas (NotificationLog) */}
      <section className="space-y-4">
        <h2 className="section-title">Últimas Notificações Registradas</h2>
        <div className="card overflow-hidden">
          {recentLogs.length === 0 ? (
            <div className="meta-text p-8 text-center">
              Nenhuma notificação registrada recentemente.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-sm text-ink-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Data e Hora</th>
                    <th scope="col" className="px-4 py-3 font-medium">Canal</th>
                    <th scope="col" className="px-4 py-3 font-medium">Tipo</th>
                    <th scope="col" className="px-4 py-3 font-medium">Destinatário</th>
                    <th scope="col" className="px-4 py-3 font-medium">Escala / Alvo</th>
                    <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {recentLogs.map((log) => {
                    const date = new Date(log.sentAt);
                    return (
                      <tr key={log.id}>
                        <td className="whitespace-nowrap px-4 py-3 text-sm tabular-nums text-ink-muted">
                          {date.toLocaleDateString('pt-BR')} {date.toLocaleTimeString('pt-BR')}
                        </td>
                        <td className="px-4 py-3 text-sm font-medium text-ink">{log.channel}</td>
                        <td className="px-4 py-3 text-sm text-ink">{log.kind}</td>
                        <td className="px-4 py-3 text-sm text-ink">
                          <span className="block font-medium">{log.recipientName}</span>
                          <span className="meta-text">{log.recipientContact}</span>
                        </td>
                        <td className="px-4 py-3 text-sm text-ink-muted">{log.slotDescription}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="badge-soft">{log.success ? 'Entregue' : 'Falha'}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

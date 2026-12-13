import { NotificationChannel, NotificationRecipient, ChannelSendResult } from './types';
import { EmailNotificationChannel } from './channels/email-channel';
import { PushNotificationChannel } from './channels/push-channel';
import { WhatsAppNotificationChannel } from './channels/whatsapp-channel';
import { SmsNotificationChannel } from './channels/sms-channel';
import { RenderedMessage, RateLimiterContract, HybridRateLimiter } from '@revezo/domain';
import {
  prisma,
  recordNotificationLog,
  reserveNotificationDelivery,
  completeNotificationDelivery,
  releaseNotificationDelivery,
} from '@revezo/db';

export interface DispatchNotificationOptions {
  recipient: NotificationRecipient;
  /**
   * Mensagem pronta ou função que a monta. A função só roda DEPOIS da reserva de idempotência,
   * para que efeitos colaterais da montagem (ex.: emitir token de confirmação, que revoga o
   * anterior) não aconteçam em envios duplicados.
   */
  message: RenderedMessage | (() => Promise<RenderedMessage>);
  assignmentId?: string;
  kind?: 'D7' | 'D2' | 'D1' | 'SUBSTITUTION' | 'OPEN_SLOT';
  forcedChannel?: 'whatsapp' | 'email' | 'push' | 'sms';
  /**
   * Chave de idempotência (ADR-022). Quando informada, o envio é reservado no banco antes de
   * sair por qualquer canal; se a chave já existir, nada é enviado (`duplicate: true`).
   */
  dedupeKey?: string;
}

export type DispatchResult = ChannelSendResult & { duplicate?: boolean };

export interface NotificationDispatcherConfig {
  dailyLimiter?: RateLimiterContract;
  maxDailyPerUser?: number;
}

export class NotificationDispatcher {
  private channels: Map<string, NotificationChannel> = new Map();
  private dailyLimiter: RateLimiterContract;
  private readonly maxDailyPerUser: number;

  constructor(config?: NotificationDispatcherConfig) {
    this.maxDailyPerUser = config?.maxDailyPerUser ?? 10;
    this.dailyLimiter =
      config?.dailyLimiter ??
      new HybridRateLimiter({
        maxAttempts: this.maxDailyPerUser,
        windowMs: 24 * 60 * 60 * 1000,
        prefix: 'notif_daily_limit',
      });

    this.registerChannel(new EmailNotificationChannel());
    this.registerChannel(new PushNotificationChannel());
    this.registerChannel(new WhatsAppNotificationChannel());
    this.registerChannel(new SmsNotificationChannel());
  }

  getDailyLimiter(): RateLimiterContract {
    return this.dailyLimiter;
  }

  registerChannel(channel: NotificationChannel) {
    this.channels.set(channel.name, channel);
  }

  private cachedFlags: Map<string, boolean> | null = null;
  private cachedFlagsExpiresAt = 0;

  /**
   * Pausa assíncrona para controle de taxa de envio (anti-bloqueio).
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async getFeatureFlagsMap(): Promise<Map<string, boolean>> {
    const now = Date.now();
    if (
      process.env.NODE_ENV !== 'test' &&
      this.cachedFlags &&
      now < this.cachedFlagsExpiresAt
    ) {
      return this.cachedFlags;
    }

    const flags = await prisma.featureFlag.findMany();
    const flagMap = new Map(flags.map((f) => [f.key, f.enabled]));

    if (process.env.NODE_ENV !== 'test') {
      this.cachedFlags = flagMap;
      this.cachedFlagsExpiresAt = now + 5000;
    }

    return flagMap;
  }

  /**
   * Envia a notificação respeitando o canal preferido, flags ativas e fallbacks automáticos.
   */
  async dispatch(options: DispatchNotificationOptions): Promise<DispatchResult> {
    const { recipient, message: messageOrBuilder, assignmentId, kind = 'D1', forcedChannel, dedupeKey } = options;

    // 1. Verificação anti-abuso: Limite diário de envios por usuário (Regra 16)
    if (recipient.userId) {
      const blockStatus = await this.dailyLimiter.isBlocked(recipient.userId);
      if (blockStatus.blocked) {
        console.warn(
          `[NotificationDispatcher] Limite diário de notificações atingido para o usuário ${recipient.userId}`
        );
        return {
          channel: forcedChannel || (recipient.preferredChannel.toLowerCase() as any) || 'email',
          success: false,
          error: 'Limite diário de notificações atingido para este usuário.',
        };
      }
    }

    // Busca feature flags ativas no banco (com cache curto em runtime para evitar N+1 em lotes/cron)
    const flagMap = await this.getFeatureFlagsMap();

    const whatsappEnabled = flagMap.get('whatsapp_enabled') ?? true;
    const smsEnabled = flagMap.get('sms_enabled') ?? false;

    // Determina a ordem de tentativa dos canais
    const channelOrder: ('whatsapp' | 'email' | 'push' | 'sms')[] = [];

    if (forcedChannel) {
      channelOrder.push(forcedChannel);
    } else {
      const preferred = recipient.preferredChannel.toLowerCase() as 'whatsapp' | 'email' | 'push' | 'sms';
      channelOrder.push(preferred);

      // Ordem de fallback padronizada
      const fallbacks: ('whatsapp' | 'email' | 'push' | 'sms')[] = ['email', 'push', 'whatsapp'];
      for (const fb of fallbacks) {
        if (!channelOrder.includes(fb)) {
          channelOrder.push(fb);
        }
      }
    }

    // Reserva atômica no banco antes de qualquer envio (concorrência e queda entre envio e registro)
    let reservationId: string | null = null;
    if (dedupeKey) {
      const firstChannel = (channelOrder[0] ?? 'email').toUpperCase() as
        | 'WHATSAPP'
        | 'EMAIL'
        | 'PUSH'
        | 'SMS';
      const reservation = await reserveNotificationDelivery({
        dedupeKey,
        kind,
        channel: firstChannel,
        assignmentId,
      });
      if (!reservation.reserved) {
        return {
          channel: channelOrder[0] ?? 'email',
          success: false,
          duplicate: true,
          error: 'Envio já realizado ou em andamento para este alvo.',
        };
      }
      reservationId = reservation.id;
    }

    let delivered = false;
    let lastResult: ChannelSendResult = {
      channel: 'email',
      success: false,
      error: 'Nenhum canal de envio disponível.',
    };

    try {
      const message =
        typeof messageOrBuilder === 'function' ? await messageOrBuilder() : messageOrBuilder;

      for (const chName of channelOrder) {
        // Checagem de feature flags
        if (chName === 'whatsapp' && !whatsappEnabled) {
          continue;
        }
        if (chName === 'sms' && !smsEnabled) {
          continue;
        }

        // Checagem de opt-out
        if (chName === 'whatsapp' && recipient.optOutWhatsapp) continue;
        if (chName === 'email' && recipient.optOutEmail) continue;
        if (chName === 'push' && recipient.optOutPush) continue;
        if (chName === 'sms' && recipient.optOutSms) continue;

        const channel = this.channels.get(chName);
        if (!channel) continue;

        // Executa o envio
        const res = await channel.send(recipient, message);
        lastResult = res;
        // Após o envio efetivo a reserva nunca é liberada (preferimos perder o registro a duplicar)
        if (res.success) delivered = true;

        const channelUpper = chName.toUpperCase() as 'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS';

        // Registra o log no banco de dados (sem dados pessoais completos)
        if (res.success && reservationId) {
          // A linha reservada passa a ser o registro do envio bem-sucedido
          await completeNotificationDelivery(reservationId, channelUpper);
        } else if (assignmentId || dedupeKey) {
          await recordNotificationLog({
            assignmentId,
            kind,
            channel: channelUpper,
            success: res.success,
            error: res.error,
          });
        }

        if (res.success) {
          // Registra o envio no contador diário anti-abuso
          if (recipient.userId) {
            await this.dailyLimiter.recordAttempt(recipient.userId);
          }

          // Pausa preventiva de 1.5s se foi WhatsApp para anti-bloqueio
          if (chName === 'whatsapp') {
            await this.delay(1500);
          }
          return res;
        }
      }
    } finally {
      // Nenhum canal entregou (ou houve exceção): libera a reserva para a próxima tentativa
      if (reservationId && !delivered) {
        await releaseNotificationDelivery(reservationId).catch(() => undefined);
      }
    }

    return lastResult;
  }

}

export const notificationDispatcher = new NotificationDispatcher();

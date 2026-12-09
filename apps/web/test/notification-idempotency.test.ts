import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NotificationDispatcher } from '../src/services/notifications/dispatcher';
import { NotificationChannel, NotificationRecipient } from '../src/services/notifications/types';
import { InMemoryRateLimiter } from '@revezo/domain';

// Simula a tabela NotificationLog com índice único em dedupeKey (P2002 em duplicidade)
const store = vi.hoisted(() => {
  const rows = new Map<string, { id: string; dedupeKey?: string; success: boolean; channel: string }>();
  let seq = 0;
  return { rows, next: () => `log-${++seq}`, reset: () => { rows.clear(); seq = 0; } };
});

vi.mock('@revezo/db', () => ({
  prisma: { featureFlag: { findMany: vi.fn().mockResolvedValue([]) } },
  recordNotificationLog: vi.fn(async (p: any) => {
    const id = store.next();
    store.rows.set(id, { id, success: p.success, channel: p.channel });
  }),
  reserveNotificationDelivery: vi.fn(async (p: any) => {
    // checagem + inserção síncronas = atomicidade do índice único
    for (const r of store.rows.values()) if (r.dedupeKey === p.dedupeKey) return { reserved: false };
    const id = store.next();
    store.rows.set(id, { id, dedupeKey: p.dedupeKey, success: false, channel: p.channel });
    return { reserved: true, id };
  }),
  completeNotificationDelivery: vi.fn(async (id: string, channel: string) => {
    const r = store.rows.get(id)!;
    r.success = true;
    r.channel = channel;
  }),
  releaseNotificationDelivery: vi.fn(async (id: string) => {
    const r = store.rows.get(id);
    if (r && !r.success) store.rows.delete(id);
  }),
}));

const recipient: NotificationRecipient = {
  userId: 'u1',
  name: 'Ana',
  email: 'ana@example.com',
  preferredChannel: 'EMAIL',
  optOutWhatsapp: true,
  optOutEmail: false,
  optOutPush: true,
  optOutSms: true,
};
const message = { subject: 's', title: 't', bodyText: 'b', bodyHtml: '<p>b</p>' };

function makeDispatcher(send: NotificationChannel['send']) {
  const d = new NotificationDispatcher({
    dailyLimiter: new InMemoryRateLimiter({ maxAttempts: 100, windowMs: 1000 }),
  });
  d.registerChannel({ name: 'email', send });
  return d;
}

describe('Idempotência de envio no banco (dedupeKey)', () => {
  beforeEach(() => store.reset());

  it('execuções concorrentes com a mesma chave enviam exatamente uma vez', async () => {
    const send = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return { success: true, channel: 'email' as const };
    });
    const d = makeDispatcher(send);
    const opts = { recipient, message, assignmentId: 'a1', kind: 'D1' as const, dedupeKey: 'reminder:D1:a1' };

    const results = await Promise.all([d.dispatch(opts), d.dispatch(opts), d.dispatch(opts)]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(results.filter((r) => r.duplicate)).toHaveLength(2);
    const owners = [...store.rows.values()].filter((r) => r.dedupeKey === 'reminder:D1:a1');
    expect(owners).toHaveLength(1);
    expect(owners[0].success).toBe(true);
  });

  it('nova execução depois de sucesso não reenvia', async () => {
    const send = vi.fn(async () => ({ success: true, channel: 'email' as const }));
    const d = makeDispatcher(send);
    const opts = { recipient, message, assignmentId: 'a1', kind: 'D2' as const, dedupeKey: 'reminder:D2:a1' };
    await d.dispatch(opts);
    const second = await d.dispatch(opts);
    expect(send).toHaveBeenCalledTimes(1);
    expect(second.duplicate).toBe(true);
  });

  it('falha em todos os canais libera a reserva e permite nova tentativa', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce({ success: false, channel: 'email', error: 'timeout' })
      .mockResolvedValueOnce({ success: true, channel: 'email' });
    const d = makeDispatcher(send as any);
    const opts = { recipient, message, assignmentId: 'a1', kind: 'D1' as const, dedupeKey: 'reminder:D1:a1' };

    const first = await d.dispatch(opts);
    expect(first.success).toBe(false);
    expect(first.duplicate).toBeUndefined();
    expect([...store.rows.values()].some((r) => r.dedupeKey)).toBe(false);

    const retry = await d.dispatch(opts);
    expect(retry.success).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('exceção no canal libera a reserva', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce({ success: true, channel: 'email' });
    const d = makeDispatcher(send as any);
    const opts = { recipient, message, kind: 'OPEN_SLOT' as const, dedupeKey: 'open-slot:s1:u1' };
    await expect(d.dispatch(opts)).rejects.toThrow('rede');
    expect((await d.dispatch(opts)).success).toBe(true);
  });

  it('queda entre envio e registro: reserva órfã impede reenvio (no máximo uma vez)', async () => {
    // Reserva existente sem sucesso = processo caiu após reservar/enviar
    store.rows.set('orfa', { id: 'orfa', dedupeKey: 'reminder:D1:a1', success: false, channel: 'EMAIL' });
    const send = vi.fn(async () => ({ success: true, channel: 'email' as const }));
    const d = makeDispatcher(send);
    const r = await d.dispatch({ recipient, message, assignmentId: 'a1', kind: 'D1', dedupeKey: 'reminder:D1:a1' });
    expect(send).not.toHaveBeenCalled();
    expect(r.duplicate).toBe(true);
  });

  it('sem dedupeKey o comportamento legado permanece (sem reserva)', async () => {
    const send = vi.fn(async () => ({ success: true, channel: 'email' as const }));
    const d = makeDispatcher(send);
    await d.dispatch({ recipient, message, assignmentId: 'a1', kind: 'SUBSTITUTION' });
    await d.dispatch({ recipient, message, assignmentId: 'a1', kind: 'SUBSTITUTION' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('respeita opt-out: sem canal permitido nada é enviado e a reserva é liberada', async () => {
    const send = vi.fn(async () => ({ success: true, channel: 'email' as const }));
    const d = makeDispatcher(send);
    const r = await d.dispatch({
      recipient: { ...recipient, optOutEmail: true },
      message,
      kind: 'OPEN_SLOT',
      dedupeKey: 'open-slot:s1:u1',
    });
    expect(r.success).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(store.rows.size).toBe(0);
  });
});

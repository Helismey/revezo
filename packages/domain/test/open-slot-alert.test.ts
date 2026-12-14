import { describe, expect, it } from 'vitest';
import {
  identifyPendingOpenSlotAlerts,
  renderOpenSlotAlertMessage,
  buildOpenSlotDedupeKey,
  buildReminderDedupeKey,
  OpenSlotCandidate,
  OpenSlotManager,
} from '../src/index.js';

const now = new Date('2026-12-10T11:00:00Z');
const inHours = (h: number) => new Date(now.getTime() + h * 3600_000);

const slot = (over: Partial<OpenSlotCandidate> = {}): OpenSlotCandidate => ({
  slotId: 's1',
  startsAt: inHours(48),
  endsAt: inHours(50),
  requiredCount: 2,
  activeAssignmentsCount: 1,
  departmentId: 'd1',
  departmentName: 'Louvor',
  churchId: 'c1',
  programTitle: 'Culto de Domingo',
  slotTitle: 'Banda',
  functionName: 'Baixo',
  ...over,
});

const manager = (over: Partial<OpenSlotManager> = {}): OpenSlotManager => ({
  userId: 'm1',
  name: 'Maria Souza',
  email: 'maria@example.com',
  preferredChannel: 'EMAIL',
  optOutWhatsapp: false,
  optOutEmail: false,
  optOutPush: false,
  optOutSms: true,
  status: 'ACTIVE',
  churchId: 'c1',
  departmentId: 'd1',
  ...over,
});

describe('Alerta de vaga aberta (OPEN_SLOT)', () => {
  it('gera um alerta por (slot, gestor) para vaga faltando dentro da janela', () => {
    const r = identifyPendingOpenSlotAlerts([slot()], [manager(), manager({ userId: 'm2' })], [], now);
    expect(r.map((a) => a.dedupeKey)).toEqual([
      buildOpenSlotDedupeKey('s1', 'm1'),
      buildOpenSlotDedupeKey('s1', 'm2'),
    ]);
    expect(r[0].missingCount).toBe(1);
  });

  it('ignora slot completo, passado ou além da janela de 168 h', () => {
    const r = identifyPendingOpenSlotAlerts(
      [
        slot({ slotId: 'cheio', activeAssignmentsCount: 2 }),
        slot({ slotId: 'passado', startsAt: inHours(-1) }),
        slot({ slotId: 'longe', startsAt: inHours(169) }),
      ],
      [manager()],
      [],
      now
    );
    expect(r).toHaveLength(0);
  });

  it('inclui o limite exato de 168 h', () => {
    const r = identifyPendingOpenSlotAlerts([slot({ startsAt: inHours(168) })], [manager()], [], now);
    expect(r).toHaveLength(1);
  });

  it('nunca notifica gestor de outra igreja, de outro departamento ou inativo', () => {
    const r = identifyPendingOpenSlotAlerts(
      [slot()],
      [
        manager({ userId: 'outra-igreja', churchId: 'c2' }),
        manager({ userId: 'outro-dep', departmentId: 'd2' }),
        manager({ userId: 'inativo', status: 'SUSPENDED' }),
        manager({ userId: 'sem-igreja', churchId: null }),
      ],
      [],
      now
    );
    expect(r).toHaveLength(0);
  });

  it('ignora slot de departamento sem igreja', () => {
    const r = identifyPendingOpenSlotAlerts(
      [slot({ churchId: null })],
      [manager({ churchId: null })],
      [],
      now
    );
    expect(r).toHaveLength(0);
  });

  it('é idempotente: pares já notificados não voltam e duplicatas de gestor são unificadas', () => {
    const notified = [buildOpenSlotDedupeKey('s1', 'm1')];
    const r = identifyPendingOpenSlotAlerts(
      [slot()],
      [manager(), manager({ userId: 'm2' }), manager({ userId: 'm2' })],
      notified,
      now
    );
    expect(r.map((a) => a.manager.userId)).toEqual(['m2']);
  });

  it('chaves de idempotência são distintas por tipo e alvo', () => {
    expect(buildReminderDedupeKey('D1', 'a1')).not.toBe(buildReminderDedupeKey('D2', 'a1'));
    expect(buildReminderDedupeKey('D1', 'a1')).not.toBe(buildOpenSlotDedupeKey('a1', 'a1'));
  });

  it('mensagem em pt-BR, sem exclamações e com escape de HTML', () => {
    const msg = renderOpenSlotAlertMessage({
      managerName: 'Maria Souza',
      departmentName: 'Louvor <b>',
      programTitle: 'Culto',
      slotTitle: 'Banda',
      functionName: null,
      startsAt: inHours(48),
      endsAt: inHours(50),
      missingCount: 2,
      openSlotsUrl: 'https://x.test/escalas?aba=vagas',
    });
    expect(msg.bodyText).toContain('Faltam 2 pessoas');
    expect(msg.bodyText).toContain('Olá, Maria.');
    expect(msg.subject).not.toContain('!');
    expect(msg.bodyText).not.toContain('!');
    expect(msg.bodyHtml).not.toContain('Louvor <b>');
    expect(msg.bodyHtml).toContain('Louvor &lt;b&gt;');
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DECLINE_REASON,
  URGENT_DECLINE_PREFIX,
  buildDeclineReason,
  isUrgentDecline,
} from '../src/lib/decline-reason';

const NOW = new Date('2026-12-13T12:00:00Z');
const inHours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

describe('motivo de desmarcação', () => {
  it('urgente só quando falta menos de 24 h e o culto ainda não começou', () => {
    expect(isUrgentDecline(inHours(2), NOW)).toBe(true);
    expect(isUrgentDecline(inHours(23.9), NOW)).toBe(true);
    expect(isUrgentDecline(inHours(24), NOW)).toBe(false);
    expect(isUrgentDecline(inHours(72), NOW)).toBe(false);
    expect(isUrgentDecline(inHours(-1), NOW)).toBe(false);
  });

  it('usa o motivo digitado, sem espaços nas pontas', () => {
    expect(buildDeclineReason('  Viagem  ', inHours(72), NOW)).toBe('Viagem');
  });

  it('motivo opcional: vazio ou só espaços vira o texto padrão', () => {
    expect(buildDeclineReason('', inHours(72), NOW)).toBe(DEFAULT_DECLINE_REASON);
    expect(buildDeclineReason('   ', inHours(72), NOW)).toBe(DEFAULT_DECLINE_REASON);
    expect(DEFAULT_DECLINE_REASON).toBe('Imprevisto informado pelo voluntário');
  });

  it('acrescenta o prefixo de urgência quando falta menos de 24 h', () => {
    expect(buildDeclineReason('Doença', inHours(5), NOW)).toBe(`${URGENT_DECLINE_PREFIX}Doença`);
    expect(buildDeclineReason('', inHours(5), NOW)).toBe(`${URGENT_DECLINE_PREFIX}${DEFAULT_DECLINE_REASON}`);
    expect(URGENT_DECLINE_PREFIX).toBe('[URGENTE <24H] ');
  });
});

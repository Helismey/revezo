/**
 * Motivo de desmarcação da própria escala. Fonte única para a tela inicial (motivo opcional) e para
 * /minha-escala (motivo obrigatório, validado pela tela antes de chegar aqui).
 */
export const DEFAULT_DECLINE_REASON = 'Imprevisto informado pelo voluntário';
export const URGENT_DECLINE_PREFIX = '[URGENTE <24H] ';

/** Falta menos de 24 h para o início (e ele ainda não começou): a liderança precisa agir já. */
export function isUrgentDecline(startsAtIso: string, now: Date = new Date()): boolean {
  const hours = (new Date(startsAtIso).getTime() - now.getTime()) / 3_600_000;
  return hours > 0 && hours < 24;
}

export function buildDeclineReason(raw: string, startsAtIso: string, now: Date = new Date()): string {
  const prefix = isUrgentDecline(startsAtIso, now) ? URGENT_DECLINE_PREFIX : '';
  return `${prefix}${raw.trim() || DEFAULT_DECLINE_REASON}`;
}

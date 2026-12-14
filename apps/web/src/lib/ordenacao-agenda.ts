import { getLocalDateString } from '@revezo/domain';

/**
 * Ordenação das listas de agenda: o que vem pela frente aparece primeiro (do mais próximo ao mais
 * distante) e o que já passou vem depois (do mais recente ao mais antigo). Funções puras.
 */

const t = (d: Date | string) => new Date(d).getTime();

/** Escalas: "futura" = a parte ainda não terminou (em andamento conta como próxima). */
export function ordenarEscalasProximasPrimeiro<T extends { slot: { startsAt: Date | string; endsAt: Date | string } }>(
  items: T[],
  agora: Date = new Date(),
): T[] {
  const futuras = items.filter((i) => t(i.slot.endsAt) >= agora.getTime());
  const passadas = items.filter((i) => t(i.slot.endsAt) < agora.getTime());
  futuras.sort((a, b) => t(a.slot.startsAt) - t(b.slot.startsAt));
  passadas.sort((a, b) => t(b.slot.startsAt) - t(a.slot.startsAt));
  return [...futuras, ...passadas];
}

/** Programas: "próximo" = a data cai hoje (dia civil em America/Sao_Paulo) ou depois. */
export function ordenarProgramasProximosPrimeiro<T extends { date: Date | string }>(
  items: T[],
  agora: Date = new Date(),
): T[] {
  const hoje = getLocalDateString(agora, 'America/Sao_Paulo');
  const proximos = items.filter((i) => getLocalDateString(i.date, 'America/Sao_Paulo') >= hoje);
  const passados = items.filter((i) => getLocalDateString(i.date, 'America/Sao_Paulo') < hoje);
  proximos.sort((a, b) => t(a.date) - t(b.date));
  passados.sort((a, b) => t(b.date) - t(a.date));
  return [...proximos, ...passados];
}

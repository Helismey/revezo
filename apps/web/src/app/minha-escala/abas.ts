/**
 * Abas de /minha-escala. A lista é a fonte única: para acrescentar a aba "Trocas" depois, basta
 * incluí-la aqui e tratar o novo id em `page.tsx` (carregar os dados só quando ela estiver ativa).
 */
export const MINHA_ESCALA_ABAS = [
  { id: 'escalas', label: 'Escalas' },
  { id: 'disponibilidade', label: 'Disponibilidade' },
] as const;

export type MinhaEscalaAbaId = (typeof MINHA_ESCALA_ABAS)[number]['id'];

type QueryValue = string | string[] | undefined;

/** Aba inicial e fallback: escalas (é também a aba com pendências, as escalas não confirmadas). */
export function resolveMinhaEscalaAba(raw: QueryValue): MinhaEscalaAbaId {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const found = MINHA_ESCALA_ABAS.find((aba) => aba.id === value);
  return found ? found.id : 'escalas';
}

/** URL de /minha-escala numa aba, preservando o resto da query (a aba pedida vence a da query). */
export function buildMinhaEscalaUrl(aba: MinhaEscalaAbaId, query: Record<string, QueryValue>): string {
  const params = new URLSearchParams({ aba });
  for (const [key, raw] of Object.entries(query)) {
    if (key === 'aba' || raw === undefined) continue;
    for (const value of Array.isArray(raw) ? raw : [raw]) params.append(key, value);
  }
  return `/minha-escala?${params.toString()}`;
}

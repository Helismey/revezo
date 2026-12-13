/**
 * Abas de /minha-escala. A lista é a fonte única: para acrescentar uma aba, inclua-a aqui e trate o
 * novo id em `page.tsx` (carregando os dados só quando ela estiver ativa).
 */
export const MINHA_ESCALA_ABAS = [
  { id: 'escalas', label: 'Escalas' },
  { id: 'trocas', label: 'Trocas' },
  { id: 'disponibilidade', label: 'Disponibilidade' },
] as const;

export type MinhaEscalaAbaId = (typeof MINHA_ESCALA_ABAS)[number]['id'];

type QueryValue = string | string[] | undefined;

export interface PendenciasMinhaEscala {
  /** Escalas futuras ainda não confirmadas (aba Escalas). */
  naoConfirmadas: number;
  /** Trocas recebidas aguardando resposta (aba Trocas). */
  trocasRecebidas: number;
}

function primeiro(raw: QueryValue): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Aba ativa: a pedida em `?aba=`; sem pedido válido, a primeira com pendência (escalas, depois
 * trocas); sem pendência, escalas.
 */
export function resolveMinhaEscalaAba(
  raw: QueryValue,
  pendencias: PendenciasMinhaEscala = { naoConfirmadas: 0, trocasRecebidas: 0 },
): MinhaEscalaAbaId {
  const found = MINHA_ESCALA_ABAS.find((aba) => aba.id === primeiro(raw));
  if (found) return found.id;
  if (pendencias.naoConfirmadas > 0) return 'escalas';
  if (pendencias.trocasRecebidas > 0) return 'trocas';
  return 'escalas';
}

export type TrocasSubAba = 'recebidas' | 'solicitadas';

/** Sub-aba da aba Trocas (`?sub=`): recebidas por padrão. */
export function resolveTrocasSub(raw: QueryValue): TrocasSubAba {
  return primeiro(raw) === 'solicitadas' ? 'solicitadas' : 'recebidas';
}

/**
 * `?escala=ID` só pré-seleciona o pedido de troca quando o ID está entre as escalas futuras elegíveis
 * do próprio usuário (já consultadas por `userId`). É conveniência de interface: a garantia de
 * que a escala é do solicitante continua na transação do backend.
 */
export function resolveEscalaSelecionada(raw: QueryValue, elegiveis: readonly string[]): string | null {
  const id = primeiro(raw);
  return id && elegiveis.includes(id) ? id : null;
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

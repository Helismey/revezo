/**
 * Resultado da geração automática de escala na camada web.
 *
 * `applyAutoScheduleWithLock` (packages/db) pula em silêncio a proposta que deixou de valer desde a
 * prévia (conflito, limite diário, indisponibilidade, voluntário inativo) e devolve só o total
 * criado. Quantas ficaram de fora sai da diferença entre o pedido e o criado (ver docs/tech-debt.md
 * sobre devolver o motivo de cada pulo na transação).
 */

export function contarNaoAplicadas(requestedCount: number, createdCount: number): number {
  return Math.max(0, requestedCount - createdCount);
}

export function montarMensagemGeracao(opts: {
  createdCount: number;
  requestedCount: number;
  /** Pastor/Ancião: as escalas ficam pendentes de aprovação dos líderes. */
  pendenteAprovacao: boolean;
}): string {
  const { createdCount, requestedCount, pendenteAprovacao } = opts;
  const naoAplicadas = contarNaoAplicadas(requestedCount, createdCount);

  const base = pendenteAprovacao
    ? `${createdCount} escala(s) gerada(s) com pendência para aprovação dos líderes de departamento!`
    : `${createdCount} escala(s) gerada(s) e atribuída(s) com sucesso!`;

  if (naoAplicadas === 0) return base;
  return `${base} ${naoAplicadas} não aplicada(s): conflito de horário, limite de 2 por dia ou indisponibilidade surgidos desde a prévia.`;
}

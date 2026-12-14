/**
 * Critério único de "vaga aberta" na camada web (layout, home, /escalas e cron de alertas).
 *
 * Escala ativa = PENDING ou CONFIRMED. PENDING_APPROVAL (aguardando aprovação do gestor), DECLINED
 * e SUBSTITUTED não preenchem a vaga. Uma parte futura está aberta quando tem menos escalas ativas
 * do que `requiredCount` OU alguém desmarcou (DECLINED), o mesmo critério da lista de
 * `getOpenSlotsWithSuggestions` (packages/db/src/transactions.ts, que ainda o repete inline; ver
 * docs/tech-debt.md). Funções puras: sem I/O.
 */

export const STATUS_ESCALA_ATIVA = ['PENDING', 'CONFIRMED'] as const;
export const STATUS_ESCALA_DESMARCADA = 'DECLINED' as const;

/** Status a carregar de `assignments` para decidir se a parte está aberta. */
export const STATUS_PARA_VAGAS = [...STATUS_ESCALA_ATIVA, STATUS_ESCALA_DESMARCADA] as const;

/**
 * Trecho do Prisma `include/select` para as consultas de contagem (layout e home). Função (e não
 * constante) para devolver um array mutável, como o Prisma exige em `status: { in }`.
 */
export function assignmentsParaVagas() {
  return {
    where: { status: { in: [...STATUS_PARA_VAGAS] as ('PENDING' | 'CONFIRMED' | 'DECLINED')[] } },
    select: { status: true as const },
  };
}

export function isEscalaAtiva(status: string): boolean {
  return (STATUS_ESCALA_ATIVA as readonly string[]).includes(status);
}

export function contarEscalasAtivas(assignments: { status: string }[]): number {
  return assignments.filter((a) => isEscalaAtiva(a.status)).length;
}

export function contarDesmarcadas(assignments: { status: string }[]): number {
  return assignments.filter((a) => a.status === STATUS_ESCALA_DESMARCADA).length;
}

/** Quantas pessoas ainda faltam na parte (nunca negativo). */
export function vagasFaltantes(requiredCount: number, ativas: number): number {
  return Math.max(0, requiredCount - ativas);
}

/** Parte com vaga aberta: falta gente ou houve desmarcação. */
export function temVagaAberta(opts: { requiredCount: number; ativas: number; desmarcadas?: number }): boolean {
  return opts.ativas < opts.requiredCount || (opts.desmarcadas ?? 0) > 0;
}

interface ParteComEscalas {
  startsAt: Date | string;
  requiredCount: number;
  assignments: { status: string }[];
  /** Quando `assignments` já vem sem DECLINED, informe aqui a contagem de desmarcadas. */
  desmarcadas?: number;
}

/** Vaga aberta de uma parte, a partir da lista de escalas dela. */
export function parteTemVagaAberta(parte: Omit<ParteComEscalas, 'startsAt'>): boolean {
  return temVagaAberta({
    requiredCount: parte.requiredCount,
    ativas: contarEscalasAtivas(parte.assignments),
    desmarcadas: contarDesmarcadas(parte.assignments) + (parte.desmarcadas ?? 0),
  });
}

/** Conta partes futuras (startsAt >= agora) com vaga aberta. */
export function contarPartesComVagaAberta(partes: ParteComEscalas[], agora: Date = new Date()): number {
  return partes.filter((p) => new Date(p.startsAt).getTime() >= agora.getTime() && parteTemVagaAberta(p)).length;
}

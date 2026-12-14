/**
 * Rotas e parâmetros de /escalas (U1: "Montagem" + "Vagas abertas").
 *
 * Funções puras: sem I/O, sem permissão. A decisão de acesso fica no servidor da página.
 */

import { contarDesmarcadas, contarEscalasAtivas, parteTemVagaAberta } from './vagas-abertas';

export type EscalasAba = 'montagem' | 'vagas';

export const ESCALAS_ABA_VAGAS_URL = '/escalas?aba=vagas';
/** Atalhos "Montar escala": abrem direto na Montagem, mesmo com vaga urgente (que mandaria para Vagas). */
export const ESCALAS_ABA_MONTAGEM_URL = '/escalas?aba=montagem';

type QueryValue = string | string[] | undefined;
export type QueryRecord = Record<string, QueryValue>;

/** Aceita só os valores conhecidos; qualquer outra coisa vira `undefined` (a aba padrão decide). */
export function parseAba(value: QueryValue): EscalasAba | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  if (v === 'vagas') return 'vagas';
  if (v === 'montagem') return 'montagem';
  return undefined;
}

/** Primeiro valor de um parâmetro de query não vazio. */
export function firstParam(value: QueryValue): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.trim() ? v.trim() : undefined;
}

/**
 * Destino do redirect de `/slots-abertos`: sempre `/escalas?aba=vagas`, preservando os demais
 * parâmetros da query (links antigos de notificações). O `aba` recebido é sobrescrito.
 */
export function buildEscalasVagasRedirect(query: QueryRecord = {}): string {
  const params = new URLSearchParams();
  params.set('aba', 'vagas');
  for (const [key, raw] of Object.entries(query)) {
    if (key === 'aba' || raw === undefined) continue;
    for (const v of Array.isArray(raw) ? raw : [raw]) params.append(key, v);
  }
  return `/escalas?${params.toString()}`;
}

/** Link para montar a escala de um programa específico. */
export function escalasDoProgramaUrl(programId: string): string {
  return `/escalas?programa=${encodeURIComponent(programId)}`;
}

interface ProgramaComVagas {
  slots: {
    startsAt: string;
    requiredCount: number;
    assignments: { status: string }[];
    /** Escalas desmarcadas (DECLINED) fora de `assignments`; `undefined` equivale a zero. */
    desmarcadas?: number;
  }[];
}

/** Conta partes futuras com vaga aberta (critério único em `vagas-abertas.ts`; sem consultar o banco). */
export function contarVagasAbertas(programs: ProgramaComVagas[], agora: Date = new Date()): number {
  let total = 0;
  for (const p of programs) {
    for (const s of p.slots) {
      if (new Date(s.startsAt).getTime() < agora.getTime()) continue;
      if (parteTemVagaAberta(s)) total += 1;
    }
  }
  return total;
}

/** Janela, em dias, para uma vaga aberta contar como urgente. */
export const VAGA_URGENTE_DIAS = 7;

interface ParteParaUrgencia {
  startsAt: string;
  requiredCount: number;
  assignments: { status: string }[];
  /** Escalas desmarcadas (DECLINED) da parte; `undefined` equivale a zero. */
  desmarcadas?: number;
}

/**
 * Há vaga urgente quando uma parte futura ainda incompleta começa nos próximos 7 dias ou tem
 * desmarcação registrada (alguém saiu e a vaga reabriu). Decisão de produto registrada em
 * docs/cliques.md: só isso faz a página abrir direto em "Vagas abertas" sem pedido explícito.
 */
export function temVagaUrgente(
  programs: { slots: ParteParaUrgencia[] }[],
  agora: Date = new Date(),
): boolean {
  const limite = agora.getTime() + VAGA_URGENTE_DIAS * 24 * 60 * 60 * 1000;
  for (const p of programs) {
    for (const s of p.slots) {
      const inicio = new Date(s.startsAt).getTime();
      if (inicio < agora.getTime()) continue;
      if (contarEscalasAtivas(s.assignments) >= s.requiredCount) continue;
      const desmarcou = contarDesmarcadas(s.assignments) + (s.desmarcadas ?? 0) > 0;
      if (inicio <= limite || desmarcou) return true;
    }
  }
  return false;
}

/**
 * Aba inicial: a explícita (`?aba=`, como nos links de notificações e do card da home) vence; com
 * programa escolhido na URL fica a Montagem; sem nada selecionado, Vagas só se houver vaga
 * urgente. Nos demais casos abre em Montagem, que é para onde o menu "Montar escalas" leva.
 */
export function abaInicial(opts: {
  aba?: EscalasAba;
  programaSelecionado: boolean;
  vagaUrgente: boolean;
}): EscalasAba {
  if (opts.aba) return opts.aba;
  if (opts.programaSelecionado) return 'montagem';
  return opts.vagaUrgente ? 'vagas' : 'montagem';
}

/**
 * Programa padrão: o `?programa=` válido (dentro do escopo carregado); senão o próximo programa
 * futuro (a partir de hoje, fuso de São Paulo); senão o mais recente já realizado; senão vazio.
 * `programs` deve vir ordenada por data crescente e já restrita ao escopo do usuário.
 */
export function programaPadrao(
  programs: { id: string; date: string }[],
  requestedId?: string,
  agora: Date = new Date(),
): string {
  if (requestedId && programs.some((p) => p.id === requestedId)) return requestedId;
  if (programs.length === 0) return '';
  const hoje = inicioDoDiaSaoPaulo(agora);
  const futuro = programs.find((p) => new Date(p.date).getTime() >= hoje);
  if (futuro) return futuro.id;
  return programs[programs.length - 1].id;
}

/** 00:00 em America/Sao_Paulo (UTC-3, sem horário de verão desde 2019), em ms epoch. */
function inicioDoDiaSaoPaulo(d: Date): number {
  const OFFSET_MS = 3 * 60 * 60 * 1000;
  const local = new Date(d.getTime() - OFFSET_MS);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + OFFSET_MS;
}

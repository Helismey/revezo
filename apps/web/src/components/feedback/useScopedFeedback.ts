'use client';

import { useEffect, useId, useMemo, useReducer, useRef } from 'react';
import {
  feedbackReducer,
  scopeToDomId,
  scopes,
  type FeedbackEntry,
  type FeedbackMap,
  type FeedbackScope,
} from './feedbackState';

export interface FeedbackOptions {
  title?: string;
  retry?: () => void;
  retryLabel?: string;
}

/** Resultado padrão de uma ação assíncrona executada por `run`. */
export interface ActionOutcome {
  ok: boolean;
  /** Mensagem de sucesso (ex.: 'Troca de Maria aprovada'). */
  message?: string;
  /** Mensagem de erro vinda do servidor. */
  error?: string;
}

export interface RunOptions {
  /** Escopo onde o sucesso é exibido. Padrão: o próprio escopo da ação. */
  successScope?: FeedbackScope;
  /** Texto quando a ação falha sem mensagem do servidor. */
  fallbackError?: string;
  /** Texto quando a rede falha (exceção). Padrão: fallbackError. */
  networkError?: string;
  /** Oferece "Tentar de novo" no erro, repetindo a mesma ação. */
  retryable?: boolean;
  retryLabel?: string;
}

export interface ScopedFeedback {
  get(scope: FeedbackScope): FeedbackEntry | undefined;
  has(scope: FeedbackScope): boolean;
  /** Mapa atual (somente leitura). Útil para testes e depuração. */
  readonly entries: FeedbackMap;
  set(scope: FeedbackScope, entry: FeedbackEntry): void;
  error(scope: FeedbackScope, message: string, options?: FeedbackOptions): void;
  success(scope: FeedbackScope, message: string, options?: FeedbackOptions): void;
  warning(scope: FeedbackScope, message: string, options?: FeedbackOptions): void;
  info(scope: FeedbackScope, message: string, options?: FeedbackOptions): void;
  /** Limpa exatamente um escopo. */
  clear(scope: FeedbackScope): void;
  /** Limpa o escopo e tudo que está aninhado nele (`escopo/...`). */
  clearTree(scope: FeedbackScope): void;
  /** Limpa todos os escopos cuja chave começa com o prefixo (ex.: `item:`). */
  clearPrefix(prefix: string): void;
  clearAll(): void;
  /** Ao fechar um modal: limpa `modal:<id>` e os campos dentro dele. */
  clearModal(id: string | number): void;
  /** Ao corrigir um campo: remove o erro dele. */
  clearField(name: string, parent?: FeedbackScope): void;
  /** Atributos de acessibilidade do campo (aria-invalid e aria-describedby). */
  fieldProps(
    name: string,
    parent?: FeedbackScope,
  ): { 'aria-invalid'?: true; 'aria-describedby'?: string };
  /** Id do elemento de erro do campo (usado por `FieldError`). */
  fieldErrorId(scope: FeedbackScope): string;
  /**
   * Executa uma ação assíncrona no escopo: limpa o feedback anterior ao começar,
   * mostra sucesso ou erro no mesmo escopo e, se `retryable`, oferece "Tentar de novo".
   * Devolve true quando a ação teve sucesso.
   */
  run(
    scope: FeedbackScope,
    action: () => Promise<ActionOutcome>,
    options?: RunOptions,
  ): Promise<boolean>;
}

const NETWORK_ERROR = 'Erro de comunicação. Verifique sua conexão e tente de novo.';

/**
 * Feedback de validação por contexto. Substitui o único `message`/`error` por tela.
 * O objeto retornado é estável entre renders; o componente re-renderiza quando o
 * estado muda. Use com `<ScopedFeedback />` e `<FieldError />`.
 */
export function useScopedFeedback(): ScopedFeedback {
  const [state, dispatch] = useReducer(feedbackReducer, {} as FeedbackMap);
  const stateRef = useRef<FeedbackMap>(state);
  stateRef.current = state;
  const baseId = useId();

  return useMemo<ScopedFeedback>(() => {
    const set = (scope: FeedbackScope, entry: FeedbackEntry) =>
      dispatch({ type: 'set', scope, entry });
    const put =
      (type: FeedbackEntry['type']) =>
      (scope: FeedbackScope, message: string, options: FeedbackOptions = {}) =>
        set(scope, { type, message, ...options });
    const clear = (scope: FeedbackScope) => dispatch({ type: 'clear', scope });
    const clearTree = (scope: FeedbackScope) => dispatch({ type: 'clearTree', scope });
    const fieldErrorId = (scope: FeedbackScope) => scopeToDomId(baseId, scope);

    // Escopos com ação em andamento: "Tentar de novo" (e cliques repetidos) não disparam a mesma
    // ação em paralelo, mesmo que a tela tenha uma trava própria de "ocupado".
    const inflight = new Set<FeedbackScope>();

    const run: ScopedFeedback['run'] = async (scope, action, options = {}) => {
      const successScope = options.successScope ?? scope;
      const execute = async (): Promise<boolean> => {
        if (inflight.has(scope)) return false;
        inflight.add(scope);
        try {
          return await attempt();
        } finally {
          inflight.delete(scope);
        }
      };
      const attempt = async (): Promise<boolean> => {
        clear(scope);
        const fail = (message: string) => {
          set(scope, {
            type: 'erro',
            message,
            ...(options.retryable
              ? { retry: () => void execute(), retryLabel: options.retryLabel }
              : {}),
          });
          return false;
        };
        let outcome: ActionOutcome;
        try {
          outcome = await action();
        } catch {
          return fail(options.networkError ?? options.fallbackError ?? NETWORK_ERROR);
        }
        if (!outcome.ok) {
          return fail(outcome.error || options.fallbackError || 'Não foi possível concluir a ação.');
        }
        // Sucesso: o erro anterior já saiu; a mensagem (se houver) nomeia o item.
        if (outcome.message) set(successScope, { type: 'sucesso', message: outcome.message });
        return true;
      };
      return execute();
    };

    return {
      get: (scope) => stateRef.current[scope],
      has: (scope) => scope in stateRef.current,
      get entries() {
        return stateRef.current;
      },
      set,
      error: put('erro'),
      success: put('sucesso'),
      warning: put('advertencia'),
      info: put('info'),
      clear,
      clearTree,
      clearPrefix: (prefix) => dispatch({ type: 'clearPrefix', prefix }),
      clearAll: () => dispatch({ type: 'clearAll' }),
      clearModal: (id) => clearTree(scopes.modal(id)),
      clearField: (name, parent) => clear(scopes.field(name, parent)),
      fieldProps: (name, parent) => {
        const scope = scopes.field(name, parent);
        return scope in stateRef.current
          ? { 'aria-invalid': true, 'aria-describedby': fieldErrorId(scope) }
          : {};
      },
      fieldErrorId,
      run,
    };
  }, [baseId]);
}

/**
 * Limpa escopos quando `dep` muda (troca de aba, filtro, item selecionado).
 * Sem `scopeList`, limpa tudo. Não roda na montagem inicial.
 */
export function useClearFeedbackOnChange(
  feedback: ScopedFeedback,
  dep: unknown,
  scopeList?: FeedbackScope[],
): void {
  const first = useRef(true);
  const list = useRef(scopeList);
  list.current = scopeList;

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!list.current) feedback.clearAll();
    else list.current.forEach((s) => feedback.clearTree(s));
  }, [dep, feedback]);
}

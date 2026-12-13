/**
 * Estado puro do feedback por escopo (sem React), para ser testável em Node.
 *
 * Um "escopo" é uma chave de contexto da interface:
 *   - `pagina`            ação da página inteira (aparece no topo da página)
 *   - `item:<id>`         ação sobre um item/linha/cartão
 *   - `modal:<id>`        ação disparada dentro de um modal
 *   - `campo:<nome>`      validação de um campo
 *   - `aba:<id>`          qualquer feedback preso a uma aba
 *
 * Escopos aninham com `/`: `modal:novo/campo:nome` pertence a `modal:novo`.
 * Limpar `modal:novo` (árvore) limpa também os campos dele.
 */
import type { AlertType } from '../AlertBanner';

export type FeedbackScope = string;

export interface FeedbackEntry {
  type: AlertType;
  message: string;
  title?: string;
  /** Presente quando a ação assíncrona pode ser repetida ("Tentar de novo"). */
  retry?: () => void;
  retryLabel?: string;
}

export type FeedbackMap = Readonly<Record<FeedbackScope, FeedbackEntry>>;

export const PAGE_SCOPE: FeedbackScope = 'pagina';

export const scopes = {
  page: PAGE_SCOPE,
  item: (id: string | number): FeedbackScope => `item:${id}`,
  modal: (id: string | number): FeedbackScope => `modal:${id}`,
  tab: (id: string | number): FeedbackScope => `aba:${id}`,
  /** Campo, opcionalmente dentro de outro escopo (modal, item, aba). */
  field: (name: string, parent?: FeedbackScope): FeedbackScope =>
    parent ? `${parent}/campo:${name}` : `campo:${name}`,
} as const;

export type FeedbackAction =
  | { type: 'set'; scope: FeedbackScope; entry: FeedbackEntry }
  | { type: 'clear'; scope: FeedbackScope }
  | { type: 'clearTree'; scope: FeedbackScope }
  | { type: 'clearPrefix'; prefix: string }
  | { type: 'clearAll' };

/** `scope` pertence à árvore de `root` (o próprio ou filho aninhado com `/`). */
export function isInTree(scope: FeedbackScope, root: FeedbackScope): boolean {
  return scope === root || scope.startsWith(`${root}/`);
}

function filterOut(state: FeedbackMap, drop: (key: string) => boolean): FeedbackMap {
  const keys = Object.keys(state);
  if (!keys.some(drop)) return state;
  const next: Record<FeedbackScope, FeedbackEntry> = {};
  for (const key of keys) {
    if (!drop(key)) next[key] = state[key];
  }
  return next;
}

export function feedbackReducer(state: FeedbackMap, action: FeedbackAction): FeedbackMap {
  switch (action.type) {
    case 'set':
      return { ...state, [action.scope]: action.entry };
    case 'clear':
      return filterOut(state, (key) => key === action.scope);
    case 'clearTree':
      return filterOut(state, (key) => isInTree(key, action.scope));
    case 'clearPrefix':
      return filterOut(state, (key) => key.startsWith(action.prefix));
    case 'clearAll':
      return Object.keys(state).length === 0 ? state : {};
    default:
      return state;
  }
}

/** Id estável e válido para HTML a partir de um escopo. */
export function scopeToDomId(base: string, scope: FeedbackScope): string {
  return `${base}-${scope.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

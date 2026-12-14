'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Comportamento básico de diálogo para os modais artesanais (os que não usam `<Modal>`):
 *  - Escape fecha (só o diálogo do topo, mesmo com diálogos empilhados);
 *  - o foco inicial vai para o primeiro campo (ou para o próprio diálogo) e volta ao elemento
 *    que abriu o diálogo ao fechar;
 *  - Tab e Shift+Tab ficam dentro do diálogo;
 *  - `aria-describedby` aponta para o primeiro texto de apoio (`.meta-text`) quando o diálogo
 *    não define um próprio.
 *
 * Uso: `const ref = useDialogBehavior(open, close)` e `ref={ref}` no elemento `role="dialog"`.
 * O elemento só precisa existir enquanto `open` for verdadeiro. `onClose` pode mudar de identidade
 * a cada render sem reiniciar o foco.
 */

const dialogStack: symbol[] = [];

const FIELD_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE_SELECTOR = `${FIELD_SELECTOR}, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])`;

let descriptionCounter = 0;

export interface DialogBehaviorOptions {
  /** `first-field` (padrão) foca o primeiro campo; `dialog` foca o próprio diálogo. */
  initialFocus?: 'first-field' | 'dialog';
}

export function useDialogBehavior<T extends HTMLElement = HTMLDivElement>(
  isOpen: boolean,
  onClose: () => void,
  options: DialogBehaviorOptions = {},
): RefObject<T | null> {
  const ref = useRef<T>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const initialFocus = options.initialFocus ?? 'first-field';

  useEffect(() => {
    if (!isOpen) return;
    const token = Symbol('dialog');
    dialogStack.push(token);
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const dialog = ref.current;
    if (dialog) {
      if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
      if (!dialog.hasAttribute('aria-describedby')) {
        const description = dialog.querySelector<HTMLElement>('p.meta-text');
        if (description) {
          if (!description.id) description.id = `dialog-desc-${++descriptionCounter}`;
          dialog.setAttribute('aria-describedby', description.id);
        }
      }
      const target = initialFocus === 'first-field' ? dialog.querySelector<HTMLElement>(FIELD_SELECTOR) : null;
      (target ?? dialog).focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key === 'Tab' && ref.current) {
        const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (items.length === 0) {
          event.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === ref.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = dialogStack.indexOf(token);
      if (index >= 0) dialogStack.splice(index, 1);
      previouslyFocused?.focus?.();
    };
  }, [isOpen, initialFocus]);

  return ref;
}

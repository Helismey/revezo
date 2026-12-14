'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight } from './Icons';

interface ScrollTabsProps {
  ariaLabel: string;
  children: React.ReactNode;
}

/**
 * Lista de abas com rolagem horizontal. Quando há abas escondidas, mostra uma seta no lado
 * correspondente (alvo de toque de 44px) para deixar claro que a lista continua.
 */
export function ScrollTabs({ ariaLabel, children }: ScrollTabsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 1);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update, children]);

  // Padrão WAI-ARIA de abas: só a aba selecionada entra na ordem do Tab (as demais, pelas setas),
  // e Home/End vão à primeira/última. Roda a cada render para acompanhar `aria-selected`.
  useEffect(() => {
    const tabs = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    if (tabs.length === 0) return;
    const selected = tabs.find((t) => t.getAttribute('aria-selected') === 'true') ?? tabs[0];
    for (const tab of tabs) tab.tabIndex = tab === selected ? 0 : -1;
  });

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const tabs = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    const index = tabs.findIndex((t) => t === document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus();
  };

  const scrollBy = (direction: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.6, behavior: reduce ? 'auto' : 'smooth' });
  };

  const arrowClass =
    'absolute top-0 z-10 flex h-full w-11 cursor-pointer items-center justify-center bg-bg text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink';

  return (
    <div className="relative border-b border-line">
      {canLeft && (
        <button type="button" aria-label="Ver abas anteriores" onClick={() => scrollBy(-1)} className={`${arrowClass} left-0`}>
          <CaretLeft size={18} aria-hidden="true" />
        </button>
      )}
      <div
        ref={ref}
        role="tablist"
        aria-label={ariaLabel}
        onScroll={update}
        onKeyDown={onTabKeyDown}
        className="flex gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      {canRight && (
        <button type="button" aria-label="Ver mais abas" onClick={() => scrollBy(1)} className={`${arrowClass} right-0`}>
          <CaretRight size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

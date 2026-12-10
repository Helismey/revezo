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

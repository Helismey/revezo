'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MenuItem, MenuBadgeCounts, groupMenuItems } from '@revezo/domain';
import { isCapacitorNative, removeSecureToken } from '@/lib/capacitor-adapter';
import { clearClientUserCache } from './PwaRegister';
import { DotsThree, SignOut, House } from './Icons';
import { NAV_ICON_MAP as ICON_MAP } from './nav-icons';

interface MobileBottomNavProps {
  primaryItems: MenuItem[];
  moreItems: MenuItem[];
  badgeCounts: MenuBadgeCounts;
  onLogout: () => Promise<void>;
}

export function MobileBottomNav({ primaryItems, moreItems, badgeCounts, onLogout }: MobileBottomNavProps) {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);

  const getBadgeValue = (badgeKind?: string): number | undefined => {
    if (badgeKind === 'pending-approvals') return badgeCounts.pendingApprovals;
    if (badgeKind === 'open-slots') return badgeCounts.openSlots;
    if (badgeKind === 'unconfirmed') return badgeCounts.unconfirmed;
    return undefined;
  };

  const moreBadgeSum = moreItems.reduce((acc, item) => {
    const val = getBadgeValue(item.badge);
    return acc + (val ?? 0);
  }, 0);

  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Esc fecha a folha, o foco entra nela ao abrir e volta ao botão Mais ao fechar
  useEffect(() => {
    if (!sheetOpen) return;
    const trigger = moreButtonRef.current;
    sheetRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setSheetOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      trigger?.focus?.();
    };
  }, [sheetOpen]);

  const tabClass = (active: boolean) =>
    `relative flex h-full min-h-touch min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 px-0.5 text-center text-[11px] transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${
      active ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
    }`;

  return (
    <>
      {/* Barra de navegação inferior (apenas mobile) */}
      <nav
        aria-label="Navegação móvel principal"
        className="fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center justify-around border-t border-line bg-surface px-1 md:hidden"
      >
        {primaryItems.map((item) => {
          const active = pathname === item.href;
          const IconComponent = ICON_MAP[item.icon] ?? House;
          const badge = getBadgeValue(item.badge);

          return (
            <Link key={item.id} href={item.href} aria-current={active ? 'page' : undefined} className={tabClass(active)}>
              <span className="relative">
                <IconComponent size={24} weight={active ? 'fill' : 'regular'} className="h-6 w-6" aria-hidden="true" />
                {badge !== undefined && badge > 0 && (
                  <span className="badge-count tabular-nums absolute -right-3 -top-2">{badge}</span>
                )}
              </span>
              <span className="max-w-full break-words leading-tight">{item.label}</span>
            </Link>
          );
        })}

        {/* Botão Mais */}
        <button
          ref={moreButtonRef}
          type="button"
          onClick={() => setSheetOpen(true)}
          className={tabClass(sheetOpen)}
          aria-expanded={sheetOpen}
          aria-label="Mais opções de menu"
        >
          <span className="relative">
            <DotsThree size={24} weight={sheetOpen ? 'fill' : 'regular'} className="h-6 w-6" aria-hidden="true" />
            {moreBadgeSum > 0 && (
              <span className="badge-count tabular-nums absolute -right-3 -top-2">{moreBadgeSum}</span>
            )}
          </span>
          <span className="leading-tight">Mais</span>
        </button>
      </nav>

      {/* Folha inferior com opções adicionais */}
      {sheetOpen && (
        <div
          className="scrim items-end p-0 md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheetOpen(false);
          }}
        >
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Opções adicionais"
            tabIndex={-1}
            className="max-h-[80vh] w-full overflow-y-auto rounded-t-sheet border-t border-line bg-surface p-5 focus:outline-hidden"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden="true" />

            <h3 className="section-title mb-3 px-2">Opções adicionais</h3>

            <div className="space-y-1">
              {groupMenuItems(moreItems).map((section) => (
                <section key={section.group} aria-label={section.label} className="pb-1">
                  <h4 className="meta-text px-3 pb-1 pt-3 font-semibold uppercase tracking-wide">{section.label}</h4>
                  {section.items.map((item) => {
                    const active = pathname === item.href;
                    const IconComponent = ICON_MAP[item.icon] ?? House;
                    const badge = getBadgeValue(item.badge);

                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => setSheetOpen(false)}
                        className={`flex min-h-touch items-center justify-between rounded-control px-3 py-3 transition-colors hover:bg-surface-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${
                          active ? 'font-semibold text-ink' : 'font-medium text-body'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <IconComponent size={20} weight={active ? 'fill' : 'regular'} className="h-5 w-5" aria-hidden="true" />
                          <span className="text-base">{item.label}</span>
                        </span>

                        {badge !== undefined && badge > 0 && <span className="badge-count tabular-nums">{badge}</span>}
                      </Link>
                    );
                  })}
                </section>
              ))}

              <form
                action={onLogout}
                onSubmit={async () => {
                  clearClientUserCache();
                  if (isCapacitorNative()) {
                    try {
                      await removeSecureToken();
                    } catch {
                      // Ignora falha de limpeza local
                    }
                  }
                }}
                className="divider mt-2 pt-2"
              >
                <button
                  type="submit"
                  className="flex min-h-touch w-full items-center gap-3 rounded-control px-3 py-3 text-left font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                >
                  <SignOut size={20} weight="regular" className="h-5 w-5" aria-hidden="true" />
                  <span className="text-base">Encerrar sessão</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

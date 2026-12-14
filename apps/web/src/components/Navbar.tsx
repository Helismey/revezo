'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MenuItem, MenuBadgeCounts, groupMenuItems, orderDesktopMenuItems } from '@revezo/domain';
import { isCapacitorNative, removeSecureToken } from '@/lib/capacitor-adapter';
import { clearClientUserCache } from './PwaRegister';
import { DotsThree, SignOut, House } from './Icons';
import { NAV_ICON_MAP as ICON_MAP } from './nav-icons';

import { ChurchSelector } from './ChurchSelector';
import { Logo } from './Logo';

interface NavbarProps {
  churchName: string;
  currentChurch?: { id: string; name: string; slug: string } | null;
  availableChurches?: { id: string; name: string; slug: string }[];
  canSwitchChurch?: boolean;
  userName: string;
  userRole: string;
  items: MenuItem[];
  badgeCounts: MenuBadgeCounts;
  onLogout: () => Promise<void>;
}

function formatRole(role: string) {
  switch (role) {
    case 'ADMIN_MASTER':
      return 'Administrador';
    case 'PASTOR':
      return 'Pastor Master';
    case 'ELDER':
      return 'Ancião';
    case 'MANAGER':
      return 'Gestor';
    default:
      return 'Voluntário';
  }
}

/**
 * Quantidade de abas visíveis na barra conforme a largura do contêiner da barra (não da janela:
 * o contêiner tem no máximo `max-w-page`, 1280px); o excedente vai para o menu Mais.
 */
function visibleCountForWidth(width: number): number {
  if (width >= 1280) return 5;
  if (width >= 1024) return 4;
  return 2;
}

/**
 * Menu flutuante acessível: aria-expanded, Esc fecha e devolve o foco ao gatilho,
 * clique fora fecha.
 */
function useFloatingMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  return { open, setOpen, close, rootRef, triggerRef };
}

export function Navbar({
  churchName,
  currentChurch,
  availableChurches = [],
  canSwitchChurch = false,
  userName,
  userRole,
  items,
  badgeCounts,
  onLogout,
}: NavbarProps) {
  const pathname = usePathname();
  const [visibleCount, setVisibleCount] = useState(3);
  const barRef = useRef<HTMLDivElement>(null);
  const moreMenu = useFloatingMenu();
  const accountMenu = useFloatingMenu();

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const update = () => setVisibleCount(visibleCountForWidth(bar.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const getBadgeValue = (badgeKind?: string): number | undefined => {
    if (badgeKind === 'pending-approvals') return badgeCounts.pendingApprovals;
    if (badgeKind === 'open-slots') return badgeCounts.openSlots;
    if (badgeKind === 'unconfirmed') return badgeCounts.unconfirmed;
    return undefined;
  };

  // Itens principais primeiro (Início, Minha escala, Montar escalas, Aprovações para a liderança):
  // o que cabe na largura fica na barra e o excedente vai para "Mais".
  const orderedItems = orderDesktopMenuItems(items);
  const visibleItems = orderedItems.slice(0, visibleCount);
  const overflowItems = orderedItems.slice(visibleCount);
  const overflowBadgeSum = overflowItems.reduce((acc, item) => acc + (getBadgeValue(item.badge) ?? 0), 0);
  const overflowActive = overflowItems.some((item) => item.href === pathname);

  const initial = userName.trim().charAt(0).toUpperCase() || '?';

  const handleLogoutSubmit = async () => {
    clearClientUserCache();
    if (isCapacitorNative()) {
      try {
        await removeSecureToken();
      } catch {
        // Ignora falha de limpeza local
      }
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div ref={barRef} className="mx-auto flex h-16 w-full max-w-page items-center gap-4 px-4 sm:px-6 md:h-20 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center rounded-control" title="Revezo — Início">
          <Logo type="icon" variant="light" className="h-8 w-auto" />
        </Link>

        {/* Abas de navegação (desktop) */}
        <nav aria-label="Navegação principal" className="hidden h-full min-w-0 flex-1 items-stretch justify-center gap-4 md:flex lg:gap-6">
          {visibleItems.map((item) => (
            <NavTab
              key={item.id}
              item={item}
              active={pathname === item.href}
              badgeCount={getBadgeValue(item.badge)}
            />
          ))}

          {overflowItems.length > 0 && (
            <div ref={moreMenu.rootRef} className="relative flex items-stretch">
              <button
                ref={moreMenu.triggerRef}
                type="button"
                className="tab"
                aria-expanded={moreMenu.open}
                aria-haspopup="menu"
                aria-controls="menu-mais"
                aria-current={overflowActive ? 'page' : undefined}
                onClick={() => {
                  accountMenu.close();
                  moreMenu.setOpen((v) => !v);
                }}
              >
                <DotsThree size={20} weight="bold" className="h-5 w-5" aria-hidden="true" />
                <span>Mais</span>
                {overflowBadgeSum > 0 && <span className="badge-count tabular-nums">{overflowBadgeSum}</span>}
              </button>

              {moreMenu.open && (
                <div id="menu-mais" role="menu" aria-label="Mais opções de navegação" className="menu-panel absolute left-1/2 top-full z-50 mt-2 w-64 -translate-x-1/2 p-2">
                  {groupMenuItems(overflowItems).map((section, index) => (
                    <div key={section.group} role="group" aria-label={section.label} className={index > 0 ? 'mt-1 border-t border-line pt-1' : undefined}>
                      <p className="meta-text px-3 pb-1 pt-2 font-semibold uppercase tracking-wide" aria-hidden="true">
                        {section.label}
                      </p>
                      {section.items.map((item) => {
                        const active = pathname === item.href;
                        const badge = getBadgeValue(item.badge);
                        const Icon = ICON_MAP[item.icon] ?? House;
                        return (
                          <Link
                            key={item.id}
                            href={item.href}
                            role="menuitem"
                            aria-current={active ? 'page' : undefined}
                            onClick={moreMenu.close}
                            className={`flex min-h-[44px] items-center justify-between gap-3 rounded-control px-3 py-2 text-sm transition-colors hover:bg-surface-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${
                              active ? 'font-semibold text-ink' : 'font-medium text-body'
                            }`}
                          >
                            <span className="flex items-center gap-3">
                              <Icon size={20} weight={active ? 'fill' : 'regular'} className="h-5 w-5" aria-hidden="true" />
                              {item.label}
                            </span>
                            {badge !== undefined && badge > 0 && <span className="badge-count tabular-nums">{badge}</span>}
                          </Link>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Congregação e conta */}
        <div className="ml-auto flex min-w-0 items-center gap-3 md:ml-0">
          <ChurchSelector
            currentChurch={currentChurch || { id: '', name: churchName, slug: '' }}
            availableChurches={availableChurches}
            canSwitch={canSwitchChurch}
          />

          <div ref={accountMenu.rootRef} className="relative shrink-0">
            <button
              ref={accountMenu.triggerRef}
              type="button"
              className="btn-icon"
              aria-label="Menu da conta"
              aria-expanded={accountMenu.open}
              aria-haspopup="menu"
              aria-controls="menu-conta"
              onClick={() => {
                moreMenu.close();
                accountMenu.setOpen((v) => !v);
              }}
            >
              <span aria-hidden="true" className="text-sm font-semibold">
                {initial}
              </span>
            </button>

            {accountMenu.open && (
              <div id="menu-conta" role="menu" aria-label="Conta" className="menu-panel absolute right-0 top-full z-50 mt-2 w-64 p-2">
                <div className="px-3 py-2">
                  <span className="block truncate text-sm font-semibold text-ink">{userName}</span>
                  <span className="meta-text">{formatRole(userRole)}</span>
                </div>
                <div className="divider my-1" />
                <form action={onLogout} onSubmit={handleLogoutSubmit}>
                  <button
                    type="submit"
                    role="menuitem"
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-control px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                  >
                    <SignOut size={20} weight="regular" className="h-5 w-5" aria-hidden="true" />
                    Sair
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function NavTab({ item, active, badgeCount }: { item: MenuItem; active: boolean; badgeCount?: number }) {
  const IconComponent = ICON_MAP[item.icon] ?? House;

  return (
    <Link href={item.href} aria-current={active ? 'page' : undefined} className="tab whitespace-nowrap">
      <IconComponent size={20} weight={active ? 'fill' : 'regular'} className="h-5 w-5" aria-hidden="true" />
      <span>{item.label}</span>
      {badgeCount !== undefined && badgeCount > 0 && <span className="badge-count tabular-nums">{badgeCount}</span>}
    </Link>
  );
}

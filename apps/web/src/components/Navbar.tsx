'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MenuItem, MenuBadgeCounts, MenuGroupSection, groupMenuItems } from '@revezo/domain';
import { isCapacitorNative, removeSecureToken } from '@/lib/capacitor-adapter';
import { clearClientUserCache } from './PwaRegister';
import { CaretDown, SignOut, House } from './Icons';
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
  const navRef = useRef<HTMLElement>(null);
  const accountMenu = useFloatingMenu();
  // Só um submenu de tema aberto por vez (como a barra de menus do Windows).
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const getBadgeValue = (badgeKind?: string): number | undefined => {
    if (badgeKind === 'pending-approvals') return badgeCounts.pendingApprovals;
    if (badgeKind === 'open-slots') return badgeCounts.openSlots;
    if (badgeKind === 'unconfirmed') return badgeCounts.unconfirmed;
    return undefined;
  };

  // A barra mostra os temas (Meu espaço, Escalas, Pessoas...). Tema com um único item visível
  // vira link direto; os demais abrem um submenu ao clicar.
  const sections = groupMenuItems(items);

  // Navegar fecha o submenu.
  useEffect(() => {
    setOpenGroup(null);
  }, [pathname]);

  // Esc fecha e devolve o foco ao tema; clique fora fecha.
  useEffect(() => {
    if (openGroup === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        navRef.current?.querySelector<HTMLElement>('button[aria-expanded="true"]')?.focus();
        setOpenGroup(null);
      }
    };
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) setOpenGroup(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [openGroup]);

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
      <div className="mx-auto flex h-16 w-full max-w-page items-center gap-2 px-4 sm:px-6 lg:gap-4 md:h-20 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center rounded-control" title="Revezo — Início">
          <Logo type="icon" variant="light" className="h-8 w-auto" />
        </Link>

        {/* Temas de navegação (desktop): o nome do tema abre o submenu com seus itens */}
        <nav
          ref={navRef}
          aria-label="Navegação principal"
          className="hidden h-full min-w-0 flex-1 items-stretch justify-center gap-1 md:flex lg:gap-4 xl:gap-6"
        >
          {sections.map((section) => {
            if (section.items.length === 1) {
              const item = section.items[0];
              return (
                <NavTab
                  key={section.group}
                  item={item}
                  active={pathname === item.href}
                  badgeCount={getBadgeValue(item.badge)}
                />
              );
            }
            return (
              <GroupMenu
                key={section.group}
                section={section}
                open={openGroup === section.group}
                anyOpen={openGroup !== null}
                pathname={pathname}
                getBadgeValue={getBadgeValue}
                onToggle={() => {
                  accountMenu.close();
                  setOpenGroup((current) => (current === section.group ? null : section.group));
                }}
                onHover={() => setOpenGroup(section.group)}
                onNavigate={() => setOpenGroup(null)}
              />
            );
          })}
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
                setOpenGroup(null);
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

/**
 * Tema da barra com submenu. Clique abre/fecha; com outro tema aberto, passar o mouse troca de submenu
 * (comportamento da barra de menus do Windows). Setas navegam pelos itens, Esc fecha.
 */
function GroupMenu({
  section,
  open,
  anyOpen,
  pathname,
  getBadgeValue,
  onToggle,
  onHover,
  onNavigate,
}: {
  section: MenuGroupSection;
  open: boolean;
  anyOpen: boolean;
  pathname: string;
  getBadgeValue: (kind?: string) => number | undefined;
  onToggle: () => void;
  onHover: () => void;
  onNavigate: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const focusFirstOnOpen = useRef(false);
  const panelId = `menu-tema-${section.group}`;
  const active = section.items.some((item) => item.href === pathname);
  const badgeSum = section.items.reduce((acc, item) => acc + (getBadgeValue(item.badge) ?? 0), 0);

  useEffect(() => {
    if (open && focusFirstOnOpen.current) {
      panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
    focusFirstOnOpen.current = false;
  }, [open]);

  const moveFocus = (event: React.KeyboardEvent, delta: number | 'first' | 'last') => {
    const entries = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (entries.length === 0) return;
    event.preventDefault();
    const current = entries.indexOf(document.activeElement as HTMLElement);
    const next =
      delta === 'first' ? 0 : delta === 'last' ? entries.length - 1 : (current + delta + entries.length) % entries.length;
    entries[next]?.focus();
  };

  return (
    <div className="relative flex items-stretch" onMouseEnter={anyOpen && !open ? onHover : undefined}>
      <button
        type="button"
        className={`tab whitespace-nowrap max-lg:text-[13px] ${open || active ? 'border-ink text-ink' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? panelId : undefined}
        data-tema-ativo={active ? 'true' : undefined}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            focusFirstOnOpen.current = true;
            onToggle();
          }
        }}
      >
        <span>{section.label}</span>
        <CaretDown size={14} weight="bold" className="hidden h-3.5 w-3.5 lg:block" aria-hidden="true" />
        {badgeSum > 0 && <span className="badge-count tabular-nums">{badgeSum}</span>}
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="menu"
          aria-label={section.label}
          className="menu-panel absolute left-0 top-full z-50 mt-2 w-64 p-2"
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') moveFocus(event, 1);
            else if (event.key === 'ArrowUp') moveFocus(event, -1);
            else if (event.key === 'Home') moveFocus(event, 'first');
            else if (event.key === 'End') moveFocus(event, 'last');
          }}
        >
          {section.items.map((item) => {
            const itemActive = pathname === item.href;
            const badge = getBadgeValue(item.badge);
            const Icon = ICON_MAP[item.icon] ?? House;
            return (
              <Link
                key={item.id}
                href={item.href}
                role="menuitem"
                aria-current={itemActive ? 'page' : undefined}
                onClick={onNavigate}
                className={`flex min-h-[44px] items-center justify-between gap-3 rounded-control px-3 py-2 text-sm transition-colors hover:bg-surface-soft focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${
                  itemActive ? 'font-semibold text-ink' : 'font-medium text-body'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon size={20} weight={itemActive ? 'fill' : 'regular'} className="h-5 w-5" aria-hidden="true" />
                  {item.label}
                </span>
                {badge !== undefined && badge > 0 && <span className="badge-count tabular-nums">{badge}</span>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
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

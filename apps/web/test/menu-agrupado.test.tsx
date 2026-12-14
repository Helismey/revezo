// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getAuthorizedMenuItems, getMobileNavigation, type UserContext } from '@revezo/domain';
import { stubBrowserApis } from './feedback/helpers';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/ChurchSelector', () => ({ ChurchSelector: () => null }));

import { Navbar } from '@/components/Navbar';
import { MobileBottomNav } from '@/components/MobileBottomNav';

const admin: UserContext = { id: 'a', globalRole: 'ADMIN_MASTER', status: 'ACTIVE', departmentMemberships: [] };
const voluntario: UserContext = {
  id: 'v',
  globalRole: 'USER',
  status: 'ACTIVE',
  departmentMemberships: [{ departmentId: 'd1', role: 'MEMBER' }],
};

beforeEach(() => {
  stubBrowserApis();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const logout = async () => {};

describe('Menu agrupado por tema', () => {
  it('celular: a folha "Mais" mostra os itens sob os títulos dos temas, sem repetir a barra inferior', () => {
    const { bottomBar, moreSheet } = getMobileNavigation(admin);
    render(<MobileBottomNav primaryItems={bottomBar} moreItems={moreSheet} badgeCounts={{}} onLogout={logout} />);
    fireEvent.click(screen.getByRole('button', { name: /mais opções de menu/i }));

    const folha = screen.getByRole('dialog');
    const titulos = within(folha)
      .getAllByRole('heading', { level: 4 })
      .map((h) => h.textContent);
    expect(titulos).toEqual(['Meu espaço', 'Escalas', 'Pessoas', 'Relatórios', 'Administração']);

    const relatorios = within(folha).getByRole('region', { name: 'Relatórios' });
    expect(within(relatorios).getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Histórico e relatórios',
      'Registro de auditoria',
    ]);
    // Itens que já estão na barra inferior não se repetem na folha.
    expect(within(folha).queryByRole('link', { name: 'Montar escalas' })).toBeNull();
    expect(within(folha).queryByRole('link', { name: 'Aprovações' })).toBeNull();
  });

  it('celular: voluntário não vê títulos de temas sem itens', () => {
    const { bottomBar, moreSheet } = getMobileNavigation(voluntario);
    render(<MobileBottomNav primaryItems={bottomBar} moreItems={moreSheet} badgeCounts={{}} onLogout={logout} />);
    fireEvent.click(screen.getByRole('button', { name: /mais opções de menu/i }));
    const titulos = within(screen.getByRole('dialog'))
      .getAllByRole('heading', { level: 4 })
      .map((h) => h.textContent);
    expect(titulos).toEqual(['Meu espaço', 'Pessoas']);
  });

  it('desktop: a barra mostra os temas e o clique abre o submenu com os itens do tema', () => {
    render(
      <Navbar
        churchName="Igreja"
        userName="Admin"
        userRole="ADMIN_MASTER"
        items={getAuthorizedMenuItems(admin)}
        badgeCounts={{ pendingApprovals: 2, openSlots: 1 }}
        onLogout={logout}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    const temas = within(nav).getAllByRole('button').map((b) => b.textContent?.replace(/\d+$/, ''));
    expect(temas).toEqual(['Meu espaço', 'Escalas', 'Pessoas', 'Relatórios', 'Administração']);
    // Fechado: nenhum item aparece.
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);

    const escalas = within(nav).getByRole('button', { name: /^Escalas/ });
    // O badge do tema soma os badges dos itens (Montar escalas 1 + Aprovações 2).
    expect(escalas.textContent).toContain('3');
    fireEvent.click(escalas);
    expect(escalas.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Escalas' });
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent?.replace(/\d+$/, ''))).toEqual([
      'Programação',
      'Montar escalas',
      'Aprovações',
    ]);

    // Outro tema aberto: o submenu anterior fecha.
    fireEvent.click(within(nav).getByRole('button', { name: /^Relatórios/ }));
    expect(screen.queryByRole('menu', { name: 'Escalas' })).toBeNull();
    expect(
      within(screen.getByRole('menu', { name: 'Relatórios' })).getAllByRole('menuitem').map((i) => i.textContent),
    ).toEqual(['Histórico e relatórios', 'Registro de auditoria']);

    // Esc fecha.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
  });

  it('desktop: tema com um único item vira link direto (voluntário em Escalas)', () => {
    render(
      <Navbar
        churchName="Igreja"
        userName="Ana"
        userRole="USER"
        items={getAuthorizedMenuItems(voluntario)}
        badgeCounts={{}}
        onLogout={logout}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getByRole('link', { name: 'Programação' })).toBeTruthy();
    expect(within(nav).getByRole('link', { name: 'Departamentos' })).toBeTruthy();
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Meu espaço']);
  });
});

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

  it('desktop: o painel "Mais" agrupa o excedente por tema e a barra principal continua plana', () => {
    // Largura de 1280px: cabem 5 itens na barra; o resto vai para "Mais".
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
    render(
      <Navbar
        churchName="Igreja"
        userName="Admin"
        userRole="ADMIN_MASTER"
        items={getAuthorizedMenuItems(admin)}
        badgeCounts={{}}
        onLogout={logout}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    // Itens principais continuam como links diretos (1 clique), sem submenu.
    expect(within(nav).getByRole('link', { name: /^minha escala/i })).toBeTruthy();
    expect(within(nav).getByRole('link', { name: /^montar escalas/i })).toBeTruthy();

    fireEvent.click(within(nav).getByRole('button', { name: /^mais/i }));
    const painel = screen.getByRole('menu', { name: /mais opções de navegação/i });
    const grupos = within(painel).getAllByRole('group').map((g) => g.getAttribute('aria-label'));
    expect(grupos.length).toBeGreaterThan(0);
    expect(new Set(grupos).size).toBe(grupos.length);
    expect(within(painel).getByRole('menuitem', { name: 'Registro de auditoria' })).toBeTruthy();
    expect(within(painel).getByRole('menuitem', { name: 'Equipe e voluntários' })).toBeTruthy();
  });
});

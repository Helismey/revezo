import { describe, expect, it } from 'vitest';
import { ALL_MENU_ITEMS } from '@revezo/domain';
import { NAV_ICON_MAP } from '../src/components/nav-icons';

describe('ícones da navegação', () => {
  it('todo item de menu tem ícone no mapa único (barra superior e inferior)', () => {
    const faltando = ALL_MENU_ITEMS.filter((i) => !NAV_ICON_MAP[i.icon]).map((i) => `${i.id}:${i.icon}`);
    expect(faltando).toEqual([]);
  });

  it('Church (Congregações) está no mapa, inclusive para o celular', () => {
    expect(NAV_ICON_MAP.Church).toBeDefined();
  });
});

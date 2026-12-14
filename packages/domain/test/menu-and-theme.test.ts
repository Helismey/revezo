import { describe, expect, it } from 'vitest';
import {
  getAuthorizedMenuItems,
  getMobileNavigation,
  orderDesktopMenuItems,
  getContrastRatio,
  validateChurchThemeColor,
  UserContext,
} from '../src/index.js';

describe('Navegação e Menus', () => {
  const membroUser: UserContext = {
    id: 'm-1',
    globalRole: 'USER',
    status: 'ACTIVE',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
  };

  const gestorUser: UserContext = {
    id: 'g-1',
    globalRole: 'USER',
    status: 'ACTIVE',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
  };

  const adminUser: UserContext = {
    id: 'a-1',
    globalRole: 'ADMIN_MASTER',
    status: 'ACTIVE',
    departmentMemberships: [],
  };

  it('exibe apenas itens pertinentes para MEMBRO', () => {
    const items = getAuthorizedMenuItems(membroUser);
    const ids = items.map((i) => i.id);

    expect(ids).toContain('inicio');
    expect(ids).toContain('minha-escala');
    expect(ids).toContain('programas');
    expect(ids).toContain('departamentos');
    expect(ids).not.toContain('configuracoes');
    expect(ids).not.toContain('auditoria');
    expect(ids).not.toContain('aprovacoes');
  });

  it('exibe itens de gestão para GESTOR', () => {
    const items = getAuthorizedMenuItems(gestorUser);
    const ids = items.map((i) => i.id);

    expect(ids).toContain('escalas');
    expect(ids).toContain('membros');
    expect(ids).toContain('aprovacoes');
    expect(ids).not.toContain('configuracoes');
    expect(ids).not.toContain('auditoria');
  });

  it('U1: não há item "slots-abertos"; "Montar escalas" leva o badge open-slots', () => {
    for (const user of [gestorUser]) {
      const items = getAuthorizedMenuItems(user);
      expect(items.map((i) => i.id)).not.toContain('slots-abertos');
      expect(items.map((i) => i.href)).not.toContain('/slots-abertos');
      const escalas = items.find((i) => i.id === 'escalas');
      expect(escalas?.label).toBe('Montar escalas');
      expect(escalas?.badge).toBe('open-slots');
      expect(items.filter((i) => i.badge === 'open-slots')).toHaveLength(1);
    }
  });

  const pastorUser: UserContext = {
    id: 'p-1',
    globalRole: 'PASTOR',
    status: 'ACTIVE',
    pastorChurchIds: ['igreja-central'],
    departmentMemberships: [],
  };

  const anciaoUser: UserContext = {
    id: 'e-1',
    globalRole: 'ELDER',
    status: 'ACTIVE',
    churchId: 'igreja-central',
    departmentMemberships: [],
  };

  it('exibe itens administrativos para ADMIN_MASTER', () => {
    const items = getAuthorizedMenuItems(adminUser);
    const ids = items.map((i) => i.id);

    expect(ids).toContain('igrejas');
    expect(ids).toContain('configuracoes');
    expect(ids).toContain('canais');
    expect(ids).toContain('auditoria');
    expect(ids).toContain('escalas');
  });

  it('exibe configurações da igreja mas OCULTA canais técnicos e auditoria para PASTOR', () => {
    const items = getAuthorizedMenuItems(pastorUser);
    const ids = items.map((i) => i.id);

    expect(ids).toContain('igrejas');
    expect(ids).toContain('configuracoes');
    expect(ids).toContain('escalas');
    expect(ids).toContain('programas');
    expect(ids).toContain('membros');
    expect(ids).toContain('aprovacoes');

    // Bloqueados para Pastor
    expect(ids).not.toContain('canais');
    expect(ids).not.toContain('auditoria');
  });

  it('exibe gestão completa da congregação mas OCULTA canais e configurações gerais para ANCIÃO', () => {
    const items = getAuthorizedMenuItems(anciaoUser);
    const ids = items.map((i) => i.id);

    expect(ids).toContain('escalas');
    expect(ids).toContain('programas');
    expect(ids).toContain('membros');
    expect(ids).toContain('aprovacoes');
    expect(ids).toContain('departamentos');

    // Bloqueados para Ancião
    expect(ids).not.toContain('igrejas');
    expect(ids).not.toContain('configuracoes');
    expect(ids).not.toContain('canais');
    expect(ids).not.toContain('auditoria');
  });

  it('divide navegação móvel em barra inferior e menu Mais', () => {
    const navMembro = getMobileNavigation(membroUser);
    expect(navMembro.bottomBar.map((i) => i.id)).toEqual(['inicio', 'minha-escala', 'programas']);
    expect(navMembro.moreSheet.map((i) => i.id)).toContain('meu-perfil');

    const navAdmin = getMobileNavigation(adminUser);
    expect(navAdmin.moreSheet.map((i) => i.id)).toContain('configuracoes');
  });

  it('não existe mais o item de menu "trocas" (virou aba de Minha escala) e Minha escala carrega o badge', () => {
    for (const u of [membroUser, gestorUser, adminUser, pastorUser, anciaoUser]) {
      const itens = getAuthorizedMenuItems(u);
      expect(itens.map((i) => i.id)).not.toContain('trocas');
      expect(itens.map((i) => i.href)).not.toContain('/trocas');
      expect(itens.find((i) => i.id === 'minha-escala')?.badge).toBe('unconfirmed');
    }
  });

  it('não existe mais o item de menu "disponibilidade" (virou aba de Minha escala)', () => {
    for (const u of [membroUser, gestorUser, adminUser, pastorUser, anciaoUser]) {
      expect(getAuthorizedMenuItems(u).map((i) => i.id)).not.toContain('disponibilidade');
      expect(getAuthorizedMenuItems(u).map((i) => i.href)).not.toContain('/disponibilidade');
    }
  });

  describe('matriz da barra inferior por perfil (4 itens + Mais)', () => {
    const matriz: Array<[string, UserContext, string[]]> = [
      ['voluntário', membroUser, ['inicio', 'minha-escala', 'programas']],
      ['gestor', gestorUser, ['inicio', 'minha-escala', 'escalas', 'aprovacoes']],
      ['ancião', anciaoUser, ['inicio', 'escalas', 'aprovacoes', 'minha-escala']],
      ['pastor', pastorUser, ['inicio', 'escalas', 'aprovacoes', 'minha-escala']],
      ['admin', adminUser, ['inicio', 'escalas', 'aprovacoes', 'minha-escala']],
    ];

    it.each(matriz)('%s: barra inferior na ordem esperada', (_nome, user, esperado) => {
      expect(getMobileNavigation(user).bottomBar.map((i) => i.id)).toEqual(esperado);
    });

    it.each(matriz)('%s: itens fora da barra ficam em Mais, sem repetir', (_nome, user, esperado) => {
      const nav = getMobileNavigation(user);
      const mais = nav.moreSheet.map((i) => i.id);
      for (const id of esperado) expect(mais).not.toContain(id);
      const todos = getAuthorizedMenuItems(user).map((i) => i.id).sort();
      expect([...nav.bottomBar.map((i) => i.id), ...mais].sort()).toEqual(todos);
    });

    it('liderança (admin, pastor, ancião): Membros vai para Mais e a Aprovações carrega o badge de pendências', () => {
      for (const user of [adminUser, pastorUser, anciaoUser]) {
        const nav = getMobileNavigation(user);
        expect(nav.moreSheet.map((i) => i.id)).toContain('membros');
        expect(nav.bottomBar.find((i) => i.id === 'aprovacoes')?.badge).toBe('pending-approvals');
      }
    });

    it('a barra inferior nunca passa de 4 itens (o quinto lugar é o botão Mais)', () => {
      for (const [, user] of matriz) {
        expect(getMobileNavigation(user).bottomBar.length).toBeLessThanOrEqual(4);
      }
    });

    it('o item de escalas se chama "Montar escalas" e mantém o id e a rota', () => {
      const escalas = getAuthorizedMenuItems(adminUser).find((i) => i.id === 'escalas');
      expect(escalas?.label).toBe('Montar escalas');
      expect(escalas?.href).toBe('/escalas');
    });
  });

  describe('barra principal do desktop (orderDesktopMenuItems)', () => {
    it.each([
      ['gestor', gestorUser],
      ['ancião', anciaoUser],
      ['pastor', pastorUser],
      ['admin', adminUser],
    ] as Array<[string, UserContext]>)('%s: Minha escala fica entre os 3 primeiros (visível antes do Mais, mesmo em 1024 px)', (_n, user) => {
      const ordenados = orderDesktopMenuItems(getAuthorizedMenuItems(user)).map((i) => i.id);
      expect(ordenados.slice(0, 3)).toContain('minha-escala');
      expect(ordenados.slice(0, 3)).toContain('inicio');
    });

    it('liderança: Início, Minha escala, Montar escalas e Aprovações são os 4 primeiros (Trocas virou aba de Minha escala)', () => {
      const ordenados = orderDesktopMenuItems(getAuthorizedMenuItems(adminUser)).map((i) => i.id);
      expect(ordenados.slice(0, 4)).toEqual(['inicio', 'minha-escala', 'escalas', 'aprovacoes']);
    });

    it('não perde nem duplica itens', () => {
      const itens = getAuthorizedMenuItems(adminUser);
      expect(orderDesktopMenuItems(itens).map((i) => i.id).sort()).toEqual(itens.map((i) => i.id).sort());
    });

    it('voluntário: Início e Minha escala vêm primeiro', () => {
      const ordenados = orderDesktopMenuItems(getAuthorizedMenuItems(membroUser)).map((i) => i.id);
      expect(ordenados.slice(0, 2)).toEqual(['inicio', 'minha-escala']);
    });
  });
});

describe('Tema da Igreja e Contraste WCAG 2.1', () => {
  it('calcula contraste da cor padrão Petróleo (#0F4C5C) sobre Branco', () => {
    const ratio = getContrastRatio('#0F4C5C', '#FFFFFF');
    expect(ratio).toBeGreaterThan(9); // 9.5:1
  });

  it('valida cor escura adequada para texto branco', () => {
    const report = validateChurchThemeColor('#0F4C5C');
    expect(report.passesWhiteText).toBe(true);
    expect(report.contrastWithWhite).toBeGreaterThanOrEqual(4.5);
  });

  it('reprova cor muito clara para texto branco e sugere tom ajustado', () => {
    const lightYellow = '#F2B632'; // Mel
    const report = validateChurchThemeColor(lightYellow);

    expect(report.passesWhiteText).toBe(false);
    expect(report.suggestedHex).toBeDefined();
    // O tom sugerido deve passar no contraste com branco
    if (report.suggestedHex) {
      expect(getContrastRatio(report.suggestedHex, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    }
  });
});

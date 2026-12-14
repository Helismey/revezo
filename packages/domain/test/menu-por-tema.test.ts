import { describe, expect, it } from 'vitest';
import {
  ALL_MENU_ITEMS,
  MENU_GROUP_LABELS,
  MENU_GROUP_ORDER,
  getAuthorizedMenuItems,
  getMobileNavigation,
  groupMenuItems,
  UserContext,
} from '../src/index.js';

const base = { status: 'ACTIVE' as const, departmentMemberships: [] as UserContext['departmentMemberships'] };
const voluntario: UserContext = { id: 'v', globalRole: 'USER', ...base, departmentMemberships: [{ departmentId: 'd1', role: 'MEMBER' }] };
const gestor: UserContext = { id: 'g', globalRole: 'USER', ...base, departmentMemberships: [{ departmentId: 'd1', role: 'MANAGER' }] };
const anciao: UserContext = { id: 'e', globalRole: 'ELDER', ...base };
const pastor: UserContext = { id: 'p', globalRole: 'PASTOR', ...base };
const admin: UserContext = { id: 'a', globalRole: 'ADMIN_MASTER', ...base };

const rotulos = (user: UserContext) => groupMenuItems(getAuthorizedMenuItems(user)).map((g) => [g.label, g.items.map((i) => i.label)]);

describe('Menu por tema', () => {
  it('são 13 itens em 5 grupos, nenhum acima de 5 itens e todos com rota única', () => {
    expect(ALL_MENU_ITEMS).toHaveLength(13);
    expect(new Set(ALL_MENU_ITEMS.map((i) => i.href)).size).toBe(13);
    for (const group of MENU_GROUP_ORDER) {
      const total = ALL_MENU_ITEMS.filter((i) => i.group === group).length;
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThanOrEqual(5);
    }
    expect(MENU_GROUP_ORDER.map((g) => MENU_GROUP_LABELS[g])).toEqual([
      'Meu espaço',
      'Escalas',
      'Pessoas',
      'Relatórios',
      'Administração',
    ]);
  });

  it('voluntário: sem Relatórios nem Administração', () => {
    expect(rotulos(voluntario)).toEqual([
      ['Meu espaço', ['Início', 'Minha escala', 'Meu perfil']],
      ['Escalas', ['Programação']],
      ['Pessoas', ['Departamentos']],
    ]);
  });

  it('gestor: ganha Montar escalas, Aprovações, Equipe e Histórico; continua sem Administração e sem auditoria', () => {
    expect(rotulos(gestor)).toEqual([
      ['Meu espaço', ['Início', 'Minha escala', 'Meu perfil']],
      ['Escalas', ['Programação', 'Montar escalas', 'Aprovações']],
      ['Pessoas', ['Equipe e voluntários', 'Departamentos']],
      ['Relatórios', ['Histórico e relatórios']],
    ]);
  });

  it('admin vê os 5 grupos e os 13 itens, com auditoria em Relatórios e Canais em Administração', () => {
    const secoes = groupMenuItems(getAuthorizedMenuItems(admin));
    expect(secoes.map((s) => s.label)).toEqual(['Meu espaço', 'Escalas', 'Pessoas', 'Relatórios', 'Administração']);
    expect(secoes.flatMap((s) => s.items)).toHaveLength(13);
    expect(secoes.find((s) => s.label === 'Relatórios')?.items.map((i) => i.label)).toEqual([
      'Histórico e relatórios',
      'Registro de auditoria',
    ]);
    expect(secoes.find((s) => s.label === 'Administração')?.items.map((i) => i.label)).toEqual([
      'Congregações',
      'Configurações',
      'Canais de envio',
    ]);
  });

  it('pastor e ancião não veem auditoria nem Canais de envio', () => {
    for (const user of [pastor, anciao]) {
      const ids = getAuthorizedMenuItems(user).map((i) => i.id);
      expect(ids).not.toContain('auditoria');
      expect(ids).not.toContain('canais');
    }
  });

  it('agrupar não altera permissões: a união dos grupos é exatamente a lista autorizada', () => {
    for (const user of [voluntario, gestor, anciao, pastor, admin]) {
      const autorizados = getAuthorizedMenuItems(user).map((i) => i.id).sort();
      const agrupados = groupMenuItems(getAuthorizedMenuItems(user)).flatMap((s) => s.items.map((i) => i.id)).sort();
      expect(agrupados).toEqual(autorizados);
    }
  });

  it('grupo vazio não aparece (usuário inativo ou sem sessão não tem seções)', () => {
    expect(groupMenuItems(getAuthorizedMenuItems({ ...voluntario, status: 'INACTIVE' }))).toEqual([]);
    expect(groupMenuItems(getAuthorizedMenuItems(null))).toEqual([]);
    expect(groupMenuItems([])).toEqual([]);
  });

  it('a folha "Mais" do celular agrupa por tema sem repetir itens da barra inferior', () => {
    for (const user of [voluntario, gestor, anciao, pastor, admin]) {
      const { bottomBar, moreSheet } = getMobileNavigation(user);
      const naBarra = new Set(bottomBar.map((i) => i.id));
      const secoes = groupMenuItems(moreSheet);
      for (const item of secoes.flatMap((s) => s.items)) expect(naBarra.has(item.id)).toBe(false);
      expect(secoes.flatMap((s) => s.items)).toHaveLength(moreSheet.length);
    }
  });
});

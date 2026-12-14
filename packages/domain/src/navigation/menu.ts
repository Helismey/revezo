import { Action, can, UserContext } from '../authz/can.js';

/** Temas do menu, na ordem em que aparecem. */
export type MenuGroup = 'meu-espaco' | 'escalas' | 'pessoas' | 'relatorios' | 'administracao';

export const MENU_GROUP_ORDER: MenuGroup[] = ['meu-espaco', 'escalas', 'pessoas', 'relatorios', 'administracao'];

export const MENU_GROUP_LABELS: Record<MenuGroup, string> = {
  'meu-espaco': 'Meu espaço',
  escalas: 'Escalas',
  pessoas: 'Pessoas',
  relatorios: 'Relatórios',
  administracao: 'Administração',
};
export type MenuBadgeKind = 'pending-approvals' | 'open-slots' | 'unconfirmed';

export interface MenuItem {
  id: string;
  label: string;
  icon: string;
  href: string;
  requires: Action;
  placement: 'primary' | 'more';
  priority: number;
  group: MenuGroup;
  badge?: MenuBadgeKind;
}

/**
 * A ordem de declaração é a ordem de exibição dentro de cada grupo (ver `groupMenuItems`).
 * `priority` e `placement` seguem governando a barra plana do desktop e a barra inferior do celular.
 */
export const ALL_MENU_ITEMS: MenuItem[] = [
  // Meu espaço
  {
    id: 'inicio',
    label: 'Início',
    icon: 'House',
    href: '/',
    requires: 'profile:view:own',
    placement: 'primary',
    priority: 10,
    group: 'meu-espaco',
  },
  {
    id: 'minha-escala',
    label: 'Minha escala',
    icon: 'CalendarCheck',
    href: '/minha-escala',
    requires: 'assignment:view:own',
    placement: 'primary',
    priority: 20,
    group: 'meu-espaco',
    // Escalas não confirmadas + trocas recebidas aguardando resposta (a aba Trocas é de Minha escala).
    badge: 'unconfirmed',
  },
  {
    id: 'meu-perfil',
    label: 'Meu perfil',
    icon: 'UserCircle',
    href: '/perfil',
    requires: 'profile:view:own',
    placement: 'more',
    priority: 80,
    group: 'meu-espaco',
  },

  // Escalas
  {
    id: 'programas',
    label: 'Programação',
    icon: 'ListBullets',
    href: '/programas',
    requires: 'program:view',
    placement: 'primary',
    priority: 40,
    group: 'escalas',
  },
  {
    id: 'escalas',
    label: 'Montar escalas',
    icon: 'ListChecks',
    href: '/escalas',
    requires: 'assignment:create',
    placement: 'primary',
    priority: 30,
    group: 'escalas',
    badge: 'open-slots',
  },
  {
    id: 'aprovacoes',
    label: 'Aprovações',
    icon: 'UserCheck',
    href: '/aprovacoes',
    requires: 'registration:approve',
    placement: 'primary',
    priority: 33,
    group: 'escalas',
    badge: 'pending-approvals',
  },

  // Pessoas
  {
    id: 'membros',
    label: 'Equipe e voluntários',
    icon: 'UsersThree',
    href: '/membros',
    requires: 'profile:view:other',
    placement: 'more',
    priority: 35,
    group: 'pessoas',
  },
  {
    id: 'departamentos',
    label: 'Departamentos',
    icon: 'SquaresFour',
    href: '/departamentos',
    requires: 'department:view',
    placement: 'more',
    priority: 60,
    group: 'pessoas',
  },

  // Relatórios
  {
    id: 'historico',
    label: 'Histórico e relatórios',
    icon: 'ChartBar',
    href: '/historico',
    requires: 'assignment:create',
    placement: 'more',
    priority: 65,
    group: 'relatorios',
  },
  {
    id: 'auditoria',
    label: 'Registro de auditoria',
    icon: 'ClipboardText',
    href: '/auditoria',
    requires: 'audit:view',
    placement: 'more',
    priority: 75,
    group: 'relatorios',
  },

  // Administração
  {
    id: 'igrejas',
    label: 'Congregações',
    icon: 'Church',
    href: '/igrejas',
    requires: 'church:create',
    placement: 'more',
    priority: 69,
    group: 'administracao',
  },
  {
    id: 'configuracoes',
    label: 'Configurações',
    icon: 'Gear',
    href: '/configuracoes',
    requires: 'church:settings:update',
    placement: 'more',
    priority: 70,
    group: 'administracao',
  },
  {
    id: 'canais',
    label: 'Canais de envio',
    icon: 'PaperPlaneTilt',
    href: '/canais',
    requires: 'system:technical:manage',
    placement: 'more',
    priority: 72,
    group: 'administracao',
  },
];

export interface MenuBadgeCounts {
  pendingApprovals?: number;
  openSlots?: number;
  unconfirmed?: number;
}

/**
 * Filtra os itens de navegação permitidos para o usuário autenticado.
 */
export function getAuthorizedMenuItems(user: UserContext | null | undefined): MenuItem[] {
  if (!user || user.status !== 'ACTIVE') {
    return [];
  }

  return ALL_MENU_ITEMS.filter((item) => {
    // Para ADMIN_MASTER: acesso irrestrito
    if (user.globalRole === 'ADMIN_MASTER') {
      return true;
    }

    // Para PASTOR ou ELDER: avaliação direta das permissões
    if (user.globalRole === 'PASTOR' || user.globalRole === 'ELDER') {
      return can(user, item.requires);
    }

    // Para gestores: verifica se possui algum departamento onde é gestor para ações de gestão
    const hasManagedDept = user.departmentMemberships.some((m) => m.role === 'MANAGER');
    const firstManagedDeptId = user.departmentMemberships.find((m) => m.role === 'MANAGER')?.departmentId;

    if (item.requires === 'profile:view:other' || item.requires === 'assignment:create' || item.requires === 'registration:approve') {
      return hasManagedDept && can(user, item.requires, { departmentId: firstManagedDeptId });
    }

    return can(user, item.requires);
  });
}

function byGroupThenPriority(a: MenuItem, b: MenuItem): number {
  return MENU_GROUP_ORDER.indexOf(a.group) - MENU_GROUP_ORDER.indexOf(b.group) || a.priority - b.priority;
}

export interface MenuGroupSection {
  group: MenuGroup;
  label: string;
  items: MenuItem[];
}

/**
 * Agrupa por tema os itens já autorizados (só apresentação: não decide permissão). Grupo sem itens visíveis
 * não aparece; dentro do grupo vale a ordem de declaração em `ALL_MENU_ITEMS`.
 */
export function groupMenuItems(items: MenuItem[]): MenuGroupSection[] {
  const order = (item: MenuItem) => ALL_MENU_ITEMS.findIndex((candidate) => candidate.id === item.id);
  return MENU_GROUP_ORDER.map((group) => ({
    group,
    label: MENU_GROUP_LABELS[group],
    items: items.filter((item) => item.group === group).sort((a, b) => order(a) - order(b)),
  })).filter((section) => section.items.length > 0);
}

/**
 * Ordem da barra principal do desktop: primeiro os itens `primary` (grupo, depois prioridade),
 * depois os `more`. O componente corta a lista conforme a largura e manda o excedente para "Mais",
 * então o que vier primeiro é o que fica visível. Não altera permissões: só ordena o que já foi autorizado.
 */
export function orderDesktopMenuItems(items: MenuItem[]): MenuItem[] {
  const primary = items.filter((i) => i.placement === 'primary').sort(byGroupThenPriority);
  const more = items.filter((i) => i.placement !== 'primary').sort(byGroupThenPriority);
  return [...primary, ...more];
}

/**
 * Ids da barra inferior do celular, na ordem em que aparecem (4 itens; o quinto lugar é o botão "Mais").
 * Liderança (admin, pastor, ancião): Início, Montar escalas, Aprovações, Minha escala.
 * Gestor: Início, Minha escala, Montar escalas, Aprovações.
 * Voluntário: Início, Minha escala, Programação.
 */
function mobilePrimaryIds(user: UserContext | null | undefined): string[] {
  const role = user?.globalRole;
  if (role === 'ADMIN_MASTER' || role === 'PASTOR' || role === 'ELDER') {
    return ['inicio', 'escalas', 'aprovacoes', 'minha-escala'];
  }
  if (user?.departmentMemberships.some((m) => m.role === 'MANAGER')) {
    return ['inicio', 'minha-escala', 'escalas', 'aprovacoes'];
  }
  return ['inicio', 'minha-escala', 'programas'];
}

/**
 * Separa os itens em barra inferior (celular) e lista do menu "Mais".
 */
export function getMobileNavigation(user: UserContext | null | undefined): {
  bottomBar: MenuItem[];
  moreSheet: MenuItem[];
} {
  const authorized = getAuthorizedMenuItems(user);
  if (authorized.length === 0) {
    return { bottomBar: [], moreSheet: [] };
  }

  const primaryIds = mobilePrimaryIds(user);

  // A barra segue a ordem do perfil (não a prioridade); itens não autorizados simplesmente não aparecem.
  const bottomBar = primaryIds
    .map((id) => authorized.find((item) => item.id === id))
    .filter((item): item is MenuItem => item !== undefined);
  const moreSheet = authorized.filter((item) => !primaryIds.includes(item.id)).sort(byGroupThenPriority);

  return { bottomBar, moreSheet };
}

import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';

/**
 * U3a: a parte do voluntário de /trocas virou a aba "Trocas" de /minha-escala. Cobre: acesso por
 * perfil (cada um age só nas próprias trocas), IDOR do `?escala=ID`, carga de dados só com a aba
 * ativa, aba inicial pela pendência e os redirects de /trocas com a query preservada.
 */
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock('../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));
vi.mock('../src/app/minha-escala/TrocasClient', () => ({ default: () => null }));
vi.mock('../src/app/minha-escala/MinhaEscalaClient', () => ({ MinhaEscalaClient: () => null }));
vi.mock('../src/app/minha-escala/MinhaEscalaAbas', () => ({ MinhaEscalaAbas: () => null }));
vi.mock('../src/app/disponibilidade/DisponibilidadeClient', () => ({ DisponibilidadeClient: () => null }));
vi.mock('../src/components/CalendarSubscriptionButton', () => ({ CalendarSubscriptionButton: () => null }));
vi.mock('../src/app/_actions/assignment-actions', () => ({
  confirmAssignmentWithResult: vi.fn(),
  declineAssignmentWithResult: vi.fn(),
}));
vi.mock('@revezo/db', () => ({
  prisma: {
    user: { findMany: vi.fn(), findUnique: vi.fn() },
    assignment: { findMany: vi.fn(), count: vi.fn() },
    swapRequest: { findMany: vi.fn(), count: vi.fn() },
  },
}));

import { prisma } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import MinhaEscalaPage from '../src/app/minha-escala/page';
import TrocasClient from '../src/app/minha-escala/TrocasClient';
import { MinhaEscalaClient } from '../src/app/minha-escala/MinhaEscalaClient';
import { MinhaEscalaAbas } from '../src/app/minha-escala/MinhaEscalaAbas';
import TrocasPage from '../src/app/trocas/page';

const IGREJA = 'igreja-1';
const base = { status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [] as string[] };

const perfis: Record<string, any> = {
  voluntario: { ...base, id: 'v1', globalRole: 'USER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }] },
  gestor: { ...base, id: 'g1', globalRole: 'USER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MANAGER' }] },
  anciao: { ...base, id: 'e1', globalRole: 'ELDER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }] },
  pastor: { ...base, id: 'p1', globalRole: 'PASTOR', churchId: null, pastorChurchIds: [IGREJA], departmentMemberships: [] },
  admin: { ...base, id: 'a1', globalRole: 'ADMIN_MASTER', churchId: null, departmentMemberships: [] },
};

function entrar(perfil: string) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'X' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({
    church: { id: IGREJA },
    activeChurch: { id: IGREJA },
  } as never);
}

function escalaFutura(id: string) {
  const startsAt = new Date(Date.now() + 3 * 86_400_000);
  return {
    id,
    slot: {
      departmentId: 'dept-a',
      functionId: null,
      title: 'Som',
      startsAt,
      endsAt: new Date(startsAt.getTime() + 7_200_000),
      program: { title: 'Culto' },
      department: { name: 'Mídia' },
      function: null,
    },
  };
}

/** Acha o elemento do tipo dado na árvore devolvida pela página e devolve suas props. */
function propsDe(tree: any, tipo: unknown): any {
  if (!tree || typeof tree !== 'object') return undefined;
  if (tree.type === tipo) return tree.props;
  for (const f of React.Children.toArray(tree.props?.children)) {
    const achado = propsDe(f, tipo);
    if (achado) return achado;
  }
  return undefined;
}

async function abrir(query: Record<string, string | string[] | undefined> = {}) {
  return MinhaEscalaPage({ searchParams: Promise.resolve(query) });
}

beforeEach(() => {
  vi.clearAllMocks();
  const db = prisma as any;
  db.assignment.count.mockResolvedValue(0);
  db.assignment.findMany.mockResolvedValue([escalaFutura('minha-1'), escalaFutura('minha-2')]);
  db.user.findMany.mockResolvedValue([]);
  db.swapRequest.count.mockResolvedValue(0);
  db.swapRequest.findMany.mockResolvedValue([]);
});

describe('aba Trocas de /minha-escala: acesso por perfil', () => {
  it.each(['voluntario', 'gestor', 'anciao', 'pastor', 'admin'])(
    '%s: abre a aba Trocas e só consulta as próprias trocas e escalas',
    async (perfil) => {
      entrar(perfil);
      const tree = await abrir({ aba: 'trocas' });
      const props = propsDe(tree, TrocasClient);
      expect(props).toBeDefined();
      expect(props.userId).toBe(perfis[perfil].id);

      const db = prisma as any;
      expect(db.assignment.findMany.mock.calls[0][0].where.userId).toBe(perfis[perfil].id);
      const trocas = db.swapRequest.findMany.mock.calls.map((c: any) => c[0].where);
      // Solicitadas: do próprio usuário. Recebidas: nunca as que ele mesmo pediu.
      expect(trocas.some((w: any) => w.requesterId === perfis[perfil].id)).toBe(true);
      expect(trocas.some((w: any) => w.status === 'PENDING_TARGET' && w.requesterId?.not === perfis[perfil].id)).toBe(true);
      // Nada de PENDING_MANAGER: a aprovação não é desta aba
      expect(JSON.stringify(trocas)).not.toContain('PENDING_MANAGER');
    },
  );

  it('sem sessão: redireciona ao login sem consultar dados', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    vi.mocked(authService.getCurrentUserContext).mockResolvedValue(null as never);
    vi.mocked(authService.getActiveChurchContext).mockResolvedValue({ church: null, activeChurch: null } as never);
    await expect(abrir({ aba: 'trocas' })).rejects.toThrow('REDIRECT:/login');
    expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
  });
});

describe('?escala=ID (IDOR): conveniência de interface, validada no servidor', () => {
  beforeEach(() => entrar('voluntario'));

  it('ID de uma escala futura do próprio usuário abre o pedido já selecionado', async () => {
    const props = propsDe(await abrir({ aba: 'trocas', escala: 'minha-2' }), TrocasClient);
    expect(props.initialAssignmentId).toBe('minha-2');
  });

  it('ID de escala alheia ou inexistente é ignorado (formulário não abre, nada vaza)', async () => {
    for (const escala of ['escala-de-outro-usuario', '', "x' OR '1'='1"]) {
      const props = propsDe(await abrir({ aba: 'trocas', escala }), TrocasClient);
      expect(props.initialAssignmentId).toBeNull();
      expect(JSON.stringify(props)).not.toContain('escala-de-outro-usuario');
    }
  });

  it('a lista de elegíveis é consultada pelo usuário e só com escalas futuras PENDING/CONFIRMED (escala já iniciada fica de fora)', async () => {
    await abrir({ aba: 'trocas', escala: 'minha-1' });
    const where = (prisma as any).assignment.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe('v1');
    expect(where.status).toEqual({ in: ['PENDING', 'CONFIRMED'] });
    expect(where.slot.startsAt.gte).toBeInstanceOf(Date);
  });

  it('com várias ocorrências de ?escala, vale a primeira, também validada', async () => {
    const props = propsDe(await abrir({ aba: 'trocas', escala: ['outra', 'minha-1'] }), TrocasClient);
    expect(props.initialAssignmentId).toBeNull();
  });
});

describe('dados só da aba ativa', () => {
  beforeEach(() => entrar('voluntario'));

  it.each(['escalas', 'disponibilidade'])('aba %s não carrega colegas elegíveis nem listas de troca', async (aba) => {
    (prisma as any).user.findUnique.mockResolvedValue({ id: 'v1', availabilities: [] });
    await abrir({ aba });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
  });

  it('aba trocas não carrega a lista de escalas do calendário', async () => {
    await abrir({ aba: 'trocas' });
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(propsDe(await abrir({ aba: 'trocas' }), MinhaEscalaClient)).toBeUndefined();
  });

  it('colegas elegíveis: ativos, da igreja ativa e dos departamentos do usuário, sem ele mesmo', async () => {
    await abrir({ aba: 'trocas' });
    const where = (prisma as any).user.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('ACTIVE');
    expect(where.id).toEqual({ not: 'v1' });
    expect(where.churchId).toBe(IGREJA);
    expect(where.memberships.some.departmentId).toEqual({ in: ['dept-a'] });
  });
});

describe('aba inicial sem ?aba: a que tem pendência', () => {
  beforeEach(() => entrar('voluntario'));

  it('trocas recebidas aguardando resposta abrem a aba Trocas', async () => {
    (prisma as any).swapRequest.count.mockResolvedValue(2);
    const tree = await abrir();
    expect(propsDe(tree, TrocasClient)).toBeDefined();
    expect(propsDe(tree, MinhaEscalaAbas).trocasRecebidas).toBe(2);
  });

  it('escala não confirmada abre Escalas (primeira aba com pendência)', async () => {
    (prisma as any).swapRequest.count.mockResolvedValue(2);
    (prisma as any).assignment.count.mockResolvedValue(1);
    (prisma as any).assignment.findMany.mockResolvedValue([]);
    const tree = await abrir();
    expect(propsDe(tree, TrocasClient)).toBeUndefined();
    expect(propsDe(tree, MinhaEscalaClient)).toBeDefined();
  });

  it('sem pendência abre Escalas; ?aba explícita vence a pendência', async () => {
    (prisma as any).assignment.findMany.mockResolvedValue([]);
    expect(propsDe(await abrir(), MinhaEscalaClient)).toBeDefined();
    (prisma as any).swapRequest.count.mockResolvedValue(5);
    expect(propsDe(await abrir({ aba: 'escalas' }), MinhaEscalaClient)).toBeDefined();
  });

  it('?sub=solicitadas abre Minhas Solicitações', async () => {
    const props = propsDe(await abrir({ aba: 'trocas', sub: 'solicitadas' }), TrocasClient);
    expect(props.initialTab).toBe('solicitadas');
    expect(propsDe(await abrir({ aba: 'trocas' }), TrocasClient).initialTab).toBe('recebidas');
  });
});

describe('/trocas: redirect de servidor para a aba Trocas, com a query preservada', () => {
  const ir = (query: Record<string, string | string[] | undefined>) => TrocasPage({ searchParams: Promise.resolve(query) });

  it('/trocas puro', async () => {
    await expect(ir({})).rejects.toThrow('REDIRECT:/minha-escala?aba=trocas');
  });

  it('preserva ?escala=ID e outros parâmetros', async () => {
    await expect(ir({ escala: 'abc' })).rejects.toThrow('REDIRECT:/minha-escala?aba=trocas&escala=abc');
    await expect(ir({ escala: 'abc', origem: 'push' })).rejects.toThrow(
      'REDIRECT:/minha-escala?aba=trocas&escala=abc&origem=push',
    );
  });

  it('?aba=solicitadas vira a sub-aba Minhas Solicitações', async () => {
    await expect(ir({ aba: 'solicitadas' })).rejects.toThrow('REDIRECT:/minha-escala?aba=trocas&sub=solicitadas');
  });

  it('?aba=aprovacoes continua indo para a Central de Aprovações', async () => {
    await expect(ir({ aba: 'aprovacoes' })).rejects.toThrow('REDIRECT:/aprovacoes?aba=trocas');
  });

  it('não é um redirect aberto: o destino é sempre local', async () => {
    await expect(ir({ aba: 'https://evil.example', next: '//evil.example' })).rejects.toThrow(
      /^REDIRECT:\/minha-escala\?aba=trocas/,
    );
  });
});

describe('selo de "Minha escala": soma trocas recebidas, no mesmo escopo da lista', () => {
  it('conta só PENDING_TARGET indicadas ao usuário ou abertas nos departamentos dele, nunca as próprias', async () => {
    const { countReceivedSwaps, buildReceivedSwapWhere } = await import('../src/lib/trocas-recebidas');
    (prisma as any).swapRequest.count.mockResolvedValue(3);
    await expect(countReceivedSwaps('v1', ['dept-a'])).resolves.toBe(3);
    const where = (prisma as any).swapRequest.count.mock.calls[0][0].where;
    expect(where).toEqual(buildReceivedSwapWhere('v1', ['dept-a']));
    expect(where.status).toBe('PENDING_TARGET');
    expect(where.requesterId).toEqual({ not: 'v1' });
    expect(where.OR).toEqual([
      { targetUserId: 'v1' },
      { targetUserId: null, assignment: { slot: { departmentId: { in: ['dept-a'] } } } },
    ]);
  });
});

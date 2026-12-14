import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * U1: /escalas com duas abas. O servidor decide a aba, valida o programa pedido contra o escopo do
 * usuário e só calcula as sugestões (getOpenSlotsWithSuggestions) com a aba Vagas ativa, sempre com a
 * lista de departamentos do gestor (nunca vazia: vazia significaria "sem filtro").
 */
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock('../../src/lib/auth-service', () => ({
  getSession: vi.fn(),
  getCurrentUserContext: vi.fn(),
  getActiveChurchContext: vi.fn(),
}));
vi.mock('../../src/app/escalas/EscalasTabs', () => ({ EscalasTabs: () => null }));
vi.mock('@revezo/db', () => ({
  getOpenSlotsWithSuggestions: vi.fn().mockResolvedValue([{ slotId: 'v1' }]),
  prisma: {
    program: { findMany: vi.fn() },
    user: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

import { getOpenSlotsWithSuggestions, prisma } from '@revezo/db';
import * as authService from '../../src/lib/auth-service';
import EscalasPage from '../../src/app/escalas/page';

const IGREJA = 'igreja-1';

const perfis: Record<string, any> = {
  voluntario: {
    id: 'm1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }],
  },
  gestor: {
    id: 'g1', globalRole: 'USER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [
      { departmentId: 'dept-a', role: 'MANAGER' },
      { departmentId: 'dept-b', role: 'MEMBER' },
    ],
  },
  anciao: {
    id: 'e1', globalRole: 'ELDER', status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [],
    departmentMemberships: [],
  },
  pastor: {
    id: 'p1', globalRole: 'PASTOR', status: 'ACTIVE', churchId: null, pastorChurchIds: [IGREJA],
    departmentMemberships: [],
  },
  admin: {
    id: 'a1', globalRole: 'ADMIN_MASTER', status: 'ACTIVE', churchId: null, pastorChurchIds: [],
    departmentMemberships: [],
  },
};

function entrar(perfil: string) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'X' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({
    church: { id: IGREJA },
    activeChurch: { id: IGREJA },
  } as never);
}

const day = (offset: number) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000);

function programa(id: string, offsetDias: number, assignments: { status: string }[] = [], requiredCount = 1, desmarcadas = 0) {
  const date = day(offsetDias);
  return {
    id,
    title: `Programa ${id}`,
    date,
    slots: [
      {
        id: `slot-${id}`,
        title: `Parte ${id}`,
        departmentId: 'dept-a',
        department: { id: 'dept-a', name: 'Louvor' },
        functionId: null,
        function: null,
        startsAt: date,
        endsAt: new Date(date.getTime() + 3600_000),
        requiredCount,
        _count: { assignments: desmarcadas },
        assignments: assignments.map((a, i) => ({ id: `a${i}`, userId: `u${i}`, user: { id: `u${i}`, name: 'N' }, ...a })),
      },
    ],
  };
}

async function renderizar(query: Record<string, string> = {}) {
  const el = (await EscalasPage({ searchParams: Promise.resolve(query) })) as React.ReactElement;
  // Localiza o elemento EscalasTabs na árvore devolvida pela página e lê as props.
  const achar = (node: any): any => {
    if (!node || typeof node !== 'object') return undefined;
    if (node.props && 'aba' in node.props && 'vagasAbertasCount' in node.props) return node;
    const kids = React.Children.toArray(node.props?.children);
    for (const k of kids) {
      const r = achar(k);
      if (r) return r;
    }
    return undefined;
  };
  return achar(el)?.props as any;
}

describe('/escalas: abas, programa inicial e escopo das sugestões', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.program.findMany).mockResolvedValue([programa('proximo', 12), programa('depois', 20)] as never);
  });

  it('voluntário recebe redirect mesmo com ?aba=vagas e nada é consultado', async () => {
    entrar('voluntario');
    await expect(EscalasPage({ searchParams: Promise.resolve({ aba: 'vagas' }) })).rejects.toThrow('REDIRECT:/');
    expect(prisma.program.findMany).not.toHaveBeenCalled();
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
  });

  it('gestor na aba Vagas: sugestões só dos departamentos que gerencia e da igreja ativa (nunca lista vazia)', async () => {
    entrar('gestor');
    const props = await renderizar({ aba: 'vagas' });
    expect(getOpenSlotsWithSuggestions).toHaveBeenCalledTimes(1);
    expect(getOpenSlotsWithSuggestions).toHaveBeenCalledWith(['dept-a'], IGREJA);
    expect(props.aba).toBe('vagas');
    expect(props.openSlots).toEqual([{ slotId: 'v1' }]);
    expect(props.managedDepartmentIds).toEqual(['dept-a']);
  });

  it.each(['anciao', 'pastor', 'admin'])('%s na aba Vagas: escopo da igreja ativa, sem filtro de departamento', async (perfil) => {
    entrar(perfil);
    await renderizar({ aba: 'vagas' });
    expect(getOpenSlotsWithSuggestions).toHaveBeenCalledWith(undefined, IGREJA);
  });

  it('aba Montagem não calcula sugestões', async () => {
    entrar('gestor');
    const props = await renderizar({ aba: 'montagem' });
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
    expect(props.aba).toBe('montagem');
    expect(props.openSlots).toBeNull();
  });

  it('sem nada selecionado e sem vaga urgente, abre em Montagem e não calcula as sugestões', async () => {
    entrar('anciao');
    const props = await renderizar();
    expect(props.aba).toBe('montagem');
    expect(props.vagasAbertasCount).toBe(2);
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
  });

  it('?aba=vagas explícito abre em Vagas mesmo sem urgência', async () => {
    entrar('anciao');
    const props = await renderizar({ aba: 'vagas' });
    expect(props.aba).toBe('vagas');
    expect(getOpenSlotsWithSuggestions).toHaveBeenCalledTimes(1);
  });

  it('vaga aberta nos próximos 7 dias abre em Vagas (e só então calcula as sugestões)', async () => {
    vi.mocked(prisma.program.findMany).mockResolvedValue([programa('urgente', 3), programa('depois', 20)] as never);
    entrar('anciao');
    const props = await renderizar();
    expect(props.aba).toBe('vagas');
    expect(getOpenSlotsWithSuggestions).toHaveBeenCalledTimes(1);
  });

  it('vaga distante com desmarcação abre em Vagas', async () => {
    vi.mocked(prisma.program.findMany).mockResolvedValue([programa('longe', 30, [], 1, 1)] as never);
    entrar('anciao');
    const props = await renderizar();
    expect(props.aba).toBe('vagas');
  });

  it('sem vagas abertas a aba inicial é Montagem', async () => {
    vi.mocked(prisma.program.findMany).mockResolvedValue([programa('cheio', 3, [{ status: 'CONFIRMED' }])] as never);
    entrar('anciao');
    const props = await renderizar();
    expect(props.aba).toBe('montagem');
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
  });

  it('?programa= válido pré-seleciona o programa e abre a Montagem', async () => {
    entrar('anciao');
    const props = await renderizar({ programa: 'depois' });
    expect(props.initialProgramId).toBe('depois');
    expect(props.aba).toBe('montagem');
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
  });

  it('?programa= fora do escopo (ou inexistente) é ignorado: volta ao próximo programa futuro', async () => {
    entrar('gestor');
    const props = await renderizar({ programa: 'de-outra-igreja' });
    expect(props.initialProgramId).toBe('proximo');
    expect(props.aba).toBe('montagem'); // nada foi selecionado de fato, mas não há urgência
  });

  it('o programa padrão é o próximo futuro, não o mais antigo', async () => {
    vi.mocked(prisma.program.findMany).mockResolvedValue(
      [programa('velho', -30), programa('passado', -2), programa('proximo', 4), programa('depois', 11)] as never,
    );
    entrar('pastor');
    const props = await renderizar({ aba: 'montagem' });
    expect(props.initialProgramId).toBe('proximo');
  });
});

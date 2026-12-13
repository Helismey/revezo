import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';

/**
 * U2: /aprovacoes passa a ter 3 abas (Cadastros, Escalas, Trocas). A visibilidade de cada aba é decidida
 * no servidor pela permissão; aba sem permissão nem é enviada ao cliente. Matriz por perfil, por URL direta,
 * mais os redirects de /trocas e o contrato de /api/trocas.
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
vi.mock('../src/app/aprovacoes/AprovacoesClient', () => ({ AprovacoesClient: () => null }));
vi.mock('../src/app/trocas/TrocasClient', () => ({ default: () => null }));
vi.mock('@revezo/db', () => ({
  prisma: {
    user: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    department: { findMany: vi.fn().mockResolvedValue([]) },
    assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    swapRequest: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
  },
}));

import { prisma } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import { AprovacoesClient } from '../src/app/aprovacoes/AprovacoesClient';
import AprovacoesPage from '../src/app/aprovacoes/page';
import TrocasPage from '../src/app/trocas/page';
import TrocasClient from '../src/app/trocas/TrocasClient';
import { GET as listarTrocas } from '../src/app/api/trocas/route';

const IGREJA = 'igreja-1';
const OUTRA = 'igreja-2';
const base = { status: 'ACTIVE', churchId: IGREJA, pastorChurchIds: [] as string[] };

const perfis: Record<string, any> = {
  gestor: { ...base, id: 'g1', globalRole: 'USER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MANAGER' }] },
  anciao: { ...base, id: 'e1', globalRole: 'ELDER', departmentMemberships: [] },
  pastor: { ...base, id: 'p1', globalRole: 'PASTOR', churchId: null, pastorChurchIds: [IGREJA], departmentMemberships: [] },
  admin: { ...base, id: 'a1', globalRole: 'ADMIN_MASTER', churchId: null, departmentMemberships: [] },
  voluntario: { ...base, id: 'v1', globalRole: 'USER', departmentMemberships: [{ departmentId: 'dept-a', role: 'MEMBER' }] },
};

function entrar(perfil: string, igrejaAtiva: string | null = IGREJA) {
  vi.mocked(authService.getSession).mockResolvedValue({ userId: perfis[perfil].id, name: 'X' } as never);
  vi.mocked(authService.getCurrentUserContext).mockResolvedValue(perfis[perfil]);
  vi.mocked(authService.getActiveChurchContext).mockResolvedValue({
    church: igrejaAtiva ? { id: igrejaAtiva } : null,
    activeChurch: igrejaAtiva ? { id: igrejaAtiva } : null,
  } as never);
}

/** Acha o elemento do cliente (mockado) na árvore devolvida pela página e devolve suas props. */
function propsDoCliente(tree: any, tipo: unknown): any {
  if (!tree || typeof tree !== 'object') return undefined;
  if (tree.type === tipo) return tree.props;
  const filhos = React.Children.toArray(tree.props?.children);
  for (const f of filhos) {
    const achado = propsDoCliente(f, tipo);
    if (achado) return achado;
  }
  return undefined;
}

async function abrirAprovacoes(aba?: string) {
  const tree = await AprovacoesPage({ searchParams: Promise.resolve(aba ? { aba } : {}) });
  return propsDoCliente(tree, AprovacoesClient);
}

describe('/aprovacoes: abas visíveis por perfil (URL direta)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.count).mockResolvedValue(0);
    vi.mocked(prisma.assignment.count).mockResolvedValue(0);
    vi.mocked(prisma.swapRequest.count).mockResolvedValue(0);
  });

  it.each(['gestor', 'anciao', 'pastor', 'admin'])('%s: vê as três abas, nesta ordem', async (perfil) => {
    entrar(perfil);
    const props = await abrirAprovacoes();
    expect(props.visibleTabs).toEqual(['cadastros', 'escalas', 'trocas']);
  });

  it('voluntário: redirecionado para a home, sem nenhuma consulta de dados', async () => {
    entrar('voluntario');
    await expect(abrirAprovacoes()).rejects.toThrow('REDIRECT:/');
    await expect(abrirAprovacoes('trocas')).rejects.toThrow('REDIRECT:/');
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.assignment.findMany).not.toHaveBeenCalled();
    expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
  });

  it('sem sessão: redireciona ao login', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    await expect(abrirAprovacoes()).rejects.toThrow('REDIRECT:/login');
  });

  it('pastor cuja igreja ativa não é dele: não recebe a aba Trocas e não consegue abri-la por ?aba=trocas', async () => {
    entrar('pastor', OUTRA);
    // Sem a aba Trocas e sem cadastro/escala por escopo, resta o que o `can()` permitir; o importante é a aba não vir
    let props: any;
    try {
      props = await abrirAprovacoes('trocas');
    } catch (e) {
      expect((e as Error).message).toMatch(/REDIRECT:\//);
      expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
      return;
    }
    expect(props.visibleTabs).not.toContain('trocas');
    expect(props.activeTab).not.toBe('trocas');
    expect(props.pendingSwaps).toBeUndefined();
    expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
  });

  describe('aba inicial', () => {
    it('primeira com pendência, na ordem Cadastros, Escalas, Trocas', async () => {
      entrar('gestor');
      vi.mocked(prisma.assignment.count).mockResolvedValue(2);
      vi.mocked(prisma.swapRequest.count).mockResolvedValue(1);
      expect((await abrirAprovacoes()).activeTab).toBe('escalas');

      vi.mocked(prisma.assignment.count).mockResolvedValue(0);
      expect((await abrirAprovacoes()).activeTab).toBe('trocas');

      vi.mocked(prisma.user.count).mockResolvedValue(3);
      expect((await abrirAprovacoes()).activeTab).toBe('cadastros');
    });

    it('sem pendência: a primeira disponível', async () => {
      entrar('anciao');
      expect((await abrirAprovacoes()).activeTab).toBe('cadastros');
    });

    it('?aba explícito vence, mesmo com pendência em outra aba', async () => {
      entrar('gestor');
      vi.mocked(prisma.user.count).mockResolvedValue(5);
      expect((await abrirAprovacoes('trocas')).activeTab).toBe('trocas');
      expect((await abrirAprovacoes('escalas')).activeTab).toBe('escalas');
    });

    it('?aba inválido é ignorado', async () => {
      entrar('gestor');
      vi.mocked(prisma.assignment.count).mockResolvedValue(1);
      expect((await abrirAprovacoes('qualquer')).activeTab).toBe('escalas');
    });
  });

  describe('dados só da aba ativa', () => {
    it('Cadastros: não consulta escalas nem trocas', async () => {
      entrar('anciao');
      const props = await abrirAprovacoes('cadastros');
      expect(props.pendingUsers).toBeDefined();
      expect(props.pendingSchedules).toBeUndefined();
      expect(props.pendingSwaps).toBeUndefined();
      expect(prisma.assignment.findMany).not.toHaveBeenCalled();
      expect(prisma.swapRequest.findMany).not.toHaveBeenCalled();
    });

    it('Trocas: só consulta as trocas, no escopo do gestor', async () => {
      entrar('gestor');
      const props = await abrirAprovacoes('trocas');
      expect(props.pendingSwaps).toEqual([]);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
      expect(prisma.assignment.findMany).not.toHaveBeenCalled();
      const where = (vi.mocked(prisma.swapRequest.findMany).mock.calls[0][0] as any).where;
      expect(where.assignment.slot.departmentId).toEqual({ in: ['dept-a'] });
      expect(where.assignment.slot.department).toEqual({ churchId: IGREJA });
    });

    it('contadores das três abas vêm sempre do servidor, no escopo', async () => {
      entrar('gestor');
      vi.mocked(prisma.user.count).mockResolvedValue(4);
      vi.mocked(prisma.assignment.count).mockResolvedValue(5);
      vi.mocked(prisma.swapRequest.count).mockResolvedValue(6);
      const props = await abrirAprovacoes('cadastros');
      expect(props.counts).toEqual({ cadastros: 4, escalas: 5, trocas: 6 });
    });
  });
});

describe('/trocas: a aprovação saiu da tela do voluntário', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    entrar('gestor');
  });

  it('/trocas?aba=aprovacoes redireciona para /aprovacoes?aba=trocas', async () => {
    await expect(TrocasPage({ searchParams: Promise.resolve({ aba: 'aprovacoes' }) })).rejects.toThrow(
      'REDIRECT:/aprovacoes?aba=trocas',
    );
  });

  it('o redirect vale para qualquer perfil (a página de destino decide o acesso)', async () => {
    entrar('voluntario');
    await expect(TrocasPage({ searchParams: Promise.resolve({ aba: 'aprovacoes' }) })).rejects.toThrow(
      'REDIRECT:/aprovacoes?aba=trocas',
    );
  });
});

describe('/trocas puro continua abrindo Recebidas', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const db = prisma as any;
    db.assignment.findMany.mockResolvedValue([]);
    db.swapRequest.findMany.mockResolvedValue([]);
    db.user.findMany.mockResolvedValue([]);
  });

  it('sem ?aba: Recebidas, sem consultar trocas para aprovação', async () => {
    entrar('gestor');
    const tree = await TrocasPage({ searchParams: Promise.resolve({}) });
    const props = propsDoCliente(tree, TrocasClient);
    expect(props.initialTab).toBe('recebidas');
    expect(props.isManager).toBeUndefined();
    expect(props.initialSwaps.paraAprovacao).toBeUndefined();
    // Nenhuma das consultas é de PENDING_MANAGER
    const consultas = vi.mocked(prisma.swapRequest.findMany).mock.calls.map((c) => JSON.stringify((c[0] as any).where));
    expect(consultas.some((w) => w.includes('PENDING_MANAGER'))).toBe(false);
  });

  it('?aba=solicitadas abre Minhas Solicitações', async () => {
    entrar('voluntario');
    const tree = await TrocasPage({ searchParams: Promise.resolve({ aba: 'solicitadas' }) });
    expect(propsDoCliente(tree, TrocasClient).initialTab).toBe('solicitadas');
  });
});

describe('GET /api/trocas: contrato mantido, escopo único', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.swapRequest.findMany).mockResolvedValue([]);
  });

  it('voluntário: paraAprovacao vazio e nenhuma consulta de PENDING_MANAGER', async () => {
    entrar('voluntario');
    const res = await listarTrocas();
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(Object.keys(json.data).sort()).toEqual(['paraAprovacao', 'recebidas', 'solicitadas']);
    expect(json.data.paraAprovacao).toEqual([]);
    const consultas = vi.mocked(prisma.swapRequest.findMany).mock.calls.map((c) => JSON.stringify((c[0] as any).where));
    expect(consultas.some((w) => w.includes('PENDING_MANAGER'))).toBe(false);
  });

  it.each([
    ['gestor', IGREJA, { departmentId: { in: ['dept-a'] }, department: { churchId: IGREJA } }],
    ['anciao', IGREJA, { department: { churchId: IGREJA } }],
    ['pastor', IGREJA, { department: { churchId: IGREJA } }],
    ['admin', IGREJA, { department: { churchId: IGREJA } }],
  ])('%s: lista as trocas pendentes dentro do escopo', async (perfil, igreja, slot) => {
    entrar(perfil as string, igreja as string);
    await listarTrocas();
    const aprovacao = vi
      .mocked(prisma.swapRequest.findMany)
      .mock.calls.map((c) => (c[0] as any).where)
      .find((w) => w.status === 'PENDING_MANAGER');
    expect(aprovacao.assignment.slot).toEqual(slot);
  });

  it('REGRESSÃO: pastor com igreja ativa que não é dele não recebe trocas de outras igrejas', async () => {
    entrar('pastor', OUTRA);
    const res = await listarTrocas();
    const json = await res.json();
    expect(json.data.paraAprovacao).toEqual([]);
    const consultas = vi.mocked(prisma.swapRequest.findMany).mock.calls.map((c) => JSON.stringify((c[0] as any).where));
    expect(consultas.some((w) => w.includes('PENDING_MANAGER'))).toBe(false);
  });

  it('sem sessão: 401', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);
    vi.mocked(authService.getCurrentUserContext).mockResolvedValue(null as never);
    const res = await listarTrocas();
    expect(res.status).toBe(401);
  });
});

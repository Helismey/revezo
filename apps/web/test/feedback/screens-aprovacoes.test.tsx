// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

const push = vi.fn();
const refresh = vi.fn();
// `?aba=` da URL simulada (mutável por teste).
let abaNaUrl: string | null = null;
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(abaNaUrl ? { aba: abaNaUrl } : {}),
}));

import {
  AprovacoesClient,
  type PendingScheduleAssignment,
  type PendingSwapApproval,
  type PendingUser,
} from '@/app/aprovacoes/AprovacoesClient';
import TrocasClient from '@/app/minha-escala/TrocasClient';

beforeEach(() => {
  stubBrowserApis();
  push.mockClear();
  refresh.mockClear();
  abaNaUrl = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ME = 'u-eu';

const swap = (id: string, nome: string, over: Partial<PendingSwapApproval> = {}): PendingSwapApproval => ({
  id,
  requesterId: `req-${id}`,
  requesterName: nome,
  targetUserId: `alvo-${id}`,
  targetUserName: 'Carlos',
  reason: null,
  updatedAt: '2030-01-01T10:00:00.000Z',
  programTitle: 'Culto de Domingo',
  departmentName: 'Louvor',
  functionName: 'Vocal',
  startsAt: '2030-01-06T13:00:00.000Z',
  ...over,
});

const usuario = (id: string, name: string): PendingUser => ({
  id,
  name,
  email: `${id}@x.org`,
  createdAt: '2030-01-01T10:00:00.000Z',
});

const escala = (id: string, userName: string, over: Partial<PendingScheduleAssignment> = {}): PendingScheduleAssignment => ({
  id,
  status: 'PENDING_APPROVAL',
  createdAt: '2030-01-01T10:00:00.000Z',
  userId: `vol-${id}`,
  userName,
  userEmail: 'e***@x.org',
  slotId: `slot-${id}`,
  slotTitle: 'Vocal',
  startsAt: '2030-01-06T13:00:00.000Z',
  endsAt: '2030-01-06T15:00:00.000Z',
  departmentId: 'd1',
  departmentName: 'Louvor',
  functionName: 'Vocal',
  programId: 'p1',
  programTitle: 'Culto',
  programDate: '2030-01-06T00:00:00.000Z',
  ...over,
});

const baseProps = {
  currentUserId: ME,
  visibleTabs: ['cadastros', 'escalas', 'trocas'] as ('cadastros' | 'escalas' | 'trocas')[],
  counts: { cadastros: 2, escalas: 3, trocas: 4 },
};

describe('AprovacoesClient: abas e contadores', () => {
  it('só renderiza as abas permitidas pelo servidor, cada uma com seu contador', () => {
    render(
      <AprovacoesClient
        {...baseProps}
        visibleTabs={['cadastros', 'trocas']}
        counts={{ cadastros: 2, escalas: 0, trocas: 4 }}
        activeTab="cadastros"
        pendingUsers={[usuario('u1', 'João'), usuario('u2', 'Ana')]}
      />,
    );
    const abas = screen.getAllByRole('tab');
    expect(abas.map((a) => a.textContent)).toEqual(['Cadastros2', 'Trocas4']);
    expect(screen.queryByRole('tab', { name: /escalas/i })).toBeNull();
  });

  it('trocar de aba limpa a mensagem da anterior e navega para ?aba= sem rolar', async () => {
    stubFetch([{ url: '/api/aprovacoes/rejeitar', json: { success: false, error: 'Falhou' }, status: 400 }]);
    render(
      <AprovacoesClient {...baseProps} activeTab="cadastros" pendingUsers={[usuario('u1', 'João')]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('tab', { name: /trocas/i }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(push).toHaveBeenCalledWith('/aprovacoes?aba=trocas', { scroll: false });
    // Dados da aba ainda não chegaram: mostra carregando, sem lista da aba anterior
    expect(screen.getByRole('status').textContent).toMatch(/Carregando/);
  });

  it('a aba ativa do servidor (voltar/avançar) atualiza a seleção', () => {
    const { rerender } = render(
      <AprovacoesClient {...baseProps} activeTab="cadastros" pendingUsers={[]} />,
    );
    expect(screen.getByRole('tab', { name: /cadastros/i }).getAttribute('aria-selected')).toBe('true');
    // Voltar/avançar: a URL passa a trazer ?aba=trocas e o servidor devolve a aba pedida.
    abaNaUrl = 'trocas';
    rerender(<AprovacoesClient {...baseProps} activeTab="trocas" pendingSwaps={[]} />);
    expect(screen.getByRole('tab', { name: /trocas/i }).getAttribute('aria-selected')).toBe('true');
  });

  it('refresh na mesma URL (sem ?aba=) não tira a pessoa da aba onde ela agiu nem apaga a mensagem', async () => {
    stubFetch([{ url: '/api/escalas/aprovar', method: 'POST', json: { success: true, message: 'x' } }]);
    const { rerender } = render(
      <AprovacoesClient {...baseProps} activeTab="escalas" pendingSchedules={[escala('e1', 'Maria')]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^aprovar$/i }));
    await screen.findByText(/escala de .* aprovada/i);
    // router.refresh(): o servidor reexecuta sem ?aba=, tudo zerou e a aba padrão passa a ser Cadastros.
    rerender(
      <AprovacoesClient
        {...baseProps}
        counts={{ cadastros: 0, escalas: 0, trocas: 0 }}
        activeTab="cadastros"
        pendingUsers={[]}
      />,
    );
    expect(screen.getByRole('tab', { name: /escalas/i }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(/escala de .* aprovada/i)).toBeTruthy();
  });

  it('voltar para /aprovacoes sem ?aba= (a URL mudou) volta a seguir a aba do servidor', () => {
    abaNaUrl = 'trocas';
    const { rerender } = render(<AprovacoesClient {...baseProps} activeTab="trocas" pendingSwaps={[]} />);
    abaNaUrl = null;
    rerender(<AprovacoesClient {...baseProps} activeTab="cadastros" pendingUsers={[]} />);
    expect(screen.getByRole('tab', { name: /cadastros/i }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('aba Trocas: ação direta no cartão', () => {
  const renderTrocas = (lista: PendingSwapApproval[] = [swap('s1', 'Maria'), swap('s2', 'Pedro')]) =>
    render(<AprovacoesClient {...baseProps} activeTab="trocas" pendingSwaps={lista} />);

  it('aprovar: 1 clique, o item sai, o contador cai e o sucesso nomeia a troca', async () => {
    const { calls } = stubFetch([{ url: '/api/trocas/aprovar', method: 'POST', json: { success: true } }]);
    renderTrocas();
    const cartao = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: /aprovar troca/i }));

    await screen.findByText('Troca de Maria aprovada');
    expect(calls[0].body).toEqual({ swapRequestId: 's1', action: 'APPROVE', notes: undefined });
    expect(screen.getAllByRole('button', { name: /aprovar troca/i })).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /trocas/i }).textContent).toBe('Trocas1');
    expect(refresh).toHaveBeenCalled();
  });

  it('rejeitar: motivo opcional no próprio cartão, com confirmação explícita e sem modal', async () => {
    const { calls } = stubFetch([{ url: '/api/trocas/aprovar', method: 'POST', json: { success: true } }]);
    renderTrocas();
    const cartao = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: 'Rejeitar' }));

    // Nada é enviado até confirmar, e não há diálogo modal
    expect(calls).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(within(cartao).getByLabelText(/motivo da rejeição/i), { target: { value: 'Conflito de escala' } });
    fireEvent.click(within(cartao).getByRole('button', { name: 'Confirmar rejeição' }));

    await screen.findByText('Troca de Maria rejeitada');
    expect(calls[0].body).toEqual({ swapRequestId: 's1', action: 'REJECT', notes: 'Conflito de escala' });
  });

  it('rejeitar sem motivo é permitido', async () => {
    const { calls } = stubFetch([{ url: '/api/trocas/aprovar', json: { success: true } }]);
    renderTrocas([swap('s1', 'Maria')]);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    await screen.findByText('Troca de Maria rejeitada');
    expect((calls[0].body as any).notes).toBeUndefined();
  });

  it('cancelar a confirmação não envia nada', () => {
    const { calls } = stubFetch([]);
    renderTrocas([swap('s1', 'Maria')]);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(calls).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Rejeitar' })).toBeTruthy();
  });

  it('falha após resposta otimista: o item volta, o erro aparece NO item e "Tentar de novo" repete', async () => {
    const { calls } = stubFetch([
      {
        url: '/api/trocas/aprovar',
        json: (_b: unknown, n: number) => (n === 1 ? { success: false, error: 'Sem permissão neste departamento.' } : { success: true }),
        status: 200,
      },
    ]);
    // 1ª resposta: success:false com status 200 também deve reverter
    renderTrocas();
    const cartaoMaria = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartaoMaria).getByRole('button', { name: /aprovar troca/i }));

    const alerta = await screen.findByRole('alert');
    // o erro está dentro do cartão da Maria, que voltou à lista, e não no do Pedro nem no topo
    expect(cartaoMaria.isConnected || screen.getByText('Maria', { exact: false })).toBeTruthy();
    const cartaoAtual = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    expect(cartaoAtual.contains(alerta)).toBe(true);
    expect(alerta.textContent).toMatch(/Sem permissão neste departamento/);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /trocas/i }).textContent).toBe('Trocas2');

    fireEvent.click(within(cartaoAtual).getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByText('Troca de Maria aprovada');
    expect(calls).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('falha de rede também reverte e mostra o erro no item', async () => {
    stubFetch([{ url: '/api/trocas/aprovar', json: {}, networkError: true }]);
    renderTrocas();
    const cartao = screen.getByText('Pedro', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: /aprovar troca/i }));
    const alerta = await screen.findByRole('alert');
    expect((screen.getByText('Pedro', { exact: false }).closest('.card') as HTMLElement).contains(alerta)).toBe(true);
  });

  it('erro de um cartão não aparece no outro', async () => {
    stubFetch([{ url: '/api/trocas/aprovar', json: { success: false, error: 'Falhou' }, status: 400 }]);
    renderTrocas();
    const cartaoPedro = screen.getByText('Pedro', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartaoPedro).getByRole('button', { name: /aprovar troca/i }));
    await screen.findByRole('alert');
    const cartaoMaria = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    expect(within(cartaoMaria).queryByRole('alert')).toBeNull();
  });

  it('preserva o rascunho de motivo de outro cartão enquanto uma ação conclui', async () => {
    stubFetch([{ url: '/api/trocas/aprovar', json: { success: true } }]);
    renderTrocas();
    const cartaoPedro = screen.getByText('Pedro', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartaoPedro).getByRole('button', { name: 'Rejeitar' }));
    fireEvent.change(within(cartaoPedro).getByLabelText(/motivo da rejeição/i), { target: { value: 'rascunho' } });

    const cartaoMaria = screen.getByText('Maria', { exact: false }).closest('.card') as HTMLElement;
    fireEvent.click(within(cartaoMaria).getByRole('button', { name: /aprovar troca/i }));
    await screen.findByText('Troca de Maria aprovada');

    expect((screen.getByLabelText(/motivo da rejeição/i) as HTMLTextAreaElement).value).toBe('rascunho');
  });

  describe('segregação de função: só sinaliza, não bloqueia', () => {
    it('solicitante: aviso discreto e os botões continuam habilitados', () => {
      renderTrocas([swap('s1', 'Eu Mesmo', { requesterId: ME })]);
      expect(screen.getByText('Você é o autor deste pedido')).toBeTruthy();
      expect((screen.getByRole('button', { name: /aprovar troca/i }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('alvo indicado: aviso próprio', () => {
      renderTrocas([swap('s1', 'Maria', { targetUserId: ME })]);
      expect(screen.getByText(/substituto indicado neste pedido/i)).toBeTruthy();
      expect(screen.queryByText('Você é o autor deste pedido')).toBeNull();
    });

    it('terceiro: sem aviso', () => {
      renderTrocas([swap('s1', 'Maria')]);
      expect(document.querySelector('[data-segregacao]')).toBeNull();
    });
  });
});

describe('aba Cadastros: inline e departamento sugerido', () => {
  const dept = (id: string, name: string) => ({ id, name, functions: [{ id: `${id}-f`, name: 'Vocal' }] });

  it('um único departamento gerido: vem pré-selecionado e Confirmar já funciona', async () => {
    const { calls } = stubFetch([{ url: '/api/aprovacoes/aprovar', json: { success: true } }]);
    render(
      <AprovacoesClient
        {...baseProps}
        activeTab="cadastros"
        pendingUsers={[usuario('u1', 'João')]}
        departments={[dept('d1', 'Louvor')]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /vincular & aprovar/i }));
    // painel inline, não modal
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByLabelText(/departamento inicial/i) as HTMLSelectElement).value).toBe('d1');
    fireEvent.click(screen.getByRole('button', { name: /confirmar aprovação/i }));
    await screen.findByText('Cadastro de João aprovado');
    expect(calls[0].body).toEqual({ userId: 'u1', departmentId: 'd1', functionIds: [] });
  });

  it('vários departamentos: nada é pré-selecionado e a escolha é obrigatória (erro junto ao campo)', async () => {
    const { calls } = stubFetch([{ url: '/api/aprovacoes/aprovar', json: { success: true } }]);
    render(
      <AprovacoesClient
        {...baseProps}
        activeTab="cadastros"
        pendingUsers={[usuario('u1', 'João')]}
        departments={[dept('d1', 'Louvor'), dept('d2', 'Mídia')]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /vincular & aprovar/i }));
    const select = screen.getByLabelText(/departamento inicial/i) as HTMLSelectElement;
    expect(select.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /confirmar aprovação/i }));
    const alerta = await screen.findByRole('alert');
    expect(alerta.textContent).toMatch(/Escolha o departamento/);
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(calls).toHaveLength(0);

    fireEvent.change(select, { target: { value: 'd2' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /confirmar aprovação/i }));
    await screen.findByText('Cadastro de João aprovado');
    expect((calls[0].body as any).departmentId).toBe('d2');
  });

  it('rejeitar exige confirmação inline e nomeia o item no sucesso', async () => {
    const { calls } = stubFetch([{ url: '/api/aprovacoes/rejeitar', json: { success: true } }]);
    render(
      <AprovacoesClient {...baseProps} activeTab="cadastros" pendingUsers={[usuario('u1', 'João')]} departments={[]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    await screen.findByText('Cadastro de João rejeitado');
  });

  it('erro de aprovação fica no cartão do cadastro, com Tentar de novo, e o painel e a escolha continuam', async () => {
    stubFetch([
      { url: '/api/aprovacoes/aprovar', json: (_b: unknown, n: number) => (n === 1 ? { success: false, error: 'Departamento fora do seu escopo.' } : { success: true }), status: 200 },
    ]);
    render(
      <AprovacoesClient
        {...baseProps}
        activeTab="cadastros"
        pendingUsers={[usuario('u1', 'João'), usuario('u2', 'Ana')]}
        departments={[dept('d1', 'Louvor')]}
      />,
    );
    const cartao = screen.getByRole('heading', { name: 'João' }).closest('.space-y-3') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: /vincular & aprovar/i }));
    fireEvent.click(within(cartao).getByRole('button', { name: /confirmar aprovação/i }));
    const alerta = await screen.findByRole('alert');
    const cartaoDepois = screen.getByRole('heading', { name: 'João' }).closest('.space-y-3') as HTMLElement;
    expect(cartaoDepois.contains(alerta)).toBe(true);
    expect(alerta.textContent).toMatch(/fora do seu escopo/);
    expect((within(cartaoDepois).getByLabelText(/departamento inicial/i) as HTMLSelectElement).value).toBe('d1');

    fireEvent.click(within(cartaoDepois).getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByText('Cadastro de João aprovado');
  });
});

describe('aba Escalas: confirmação inline e erros por contexto', () => {
  const props = (lista: PendingScheduleAssignment[]) => ({
    ...baseProps,
    activeTab: 'escalas' as const,
    pendingSchedules: lista,
    activeVolunteers: [
      { id: 'novo', name: 'Substituto', departmentIds: ['d1'] },
    ],
  });

  it('aprovar uma escala: 1 clique, mensagem nomeia o voluntário', async () => {
    const { calls } = stubFetch([{ url: '/api/escalas/aprovar', method: 'POST', json: { success: true, message: 'x' } }]);
    render(<AprovacoesClient {...props([escala('a1', 'Ana')])} />);
    fireEvent.click(screen.getByRole('button', { name: /^aprovar$/i }));
    await screen.findByText('Escala de Ana aprovada');
    expect(calls[0].body).toEqual({ assignmentIds: ['a1'] });
  });

  it('rejeitar: confirma no item, com motivo opcional, e reabre a vaga', async () => {
    const { calls } = stubFetch([{ url: '/api/escalas/aprovar', method: 'DELETE', json: { success: true } }]);
    render(<AprovacoesClient {...props([escala('a1', 'Ana')])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(calls).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'Indisponível' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    await screen.findByText(/Escala de Ana rejeitada/);
    expect(calls[0].body).toEqual({ assignmentIds: ['a1'], reason: 'Indisponível' });
  });

  it('aprovar em lote pede confirmação inline antes de enviar', async () => {
    const { calls } = stubFetch([{ url: '/api/escalas/aprovar', method: 'POST', json: { success: true, message: '2 escala(s) aprovada(s)' } }]);
    render(<AprovacoesClient {...props([escala('a1', 'Ana'), escala('a2', 'Bia')])} />);
    fireEvent.click(screen.getByRole('button', { name: /selecionar todas/i }));
    fireEvent.click(screen.getByRole('button', { name: /aprovar selecionadas \(2\)/i }));
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar aprovação' }));
    await screen.findByText('2 escala(s) aprovada(s)');
    expect((calls[0].body as any).assignmentIds).toEqual(['a1', 'a2']);
  });

  it('erro do modal de ajuste aparece DENTRO do modal e some ao fechar', async () => {
    stubFetch([{ url: '/api/escalas/aprovar', method: 'PUT', json: { success: false, error: 'Voluntário já escalado.' }, status: 409 }]);
    render(<AprovacoesClient {...props([escala('a1', 'Ana')])} />);
    fireEvent.click(screen.getByRole('button', { name: /ajustar voluntário/i }));
    const painel = screen.getByRole('dialog');
    fireEvent.change(within(painel).getByLabelText(/novo voluntário/i), { target: { value: 'novo' } });
    fireEvent.click(within(painel).getByRole('button', { name: /salvar & aprovar/i }));
    const alerta = await screen.findByRole('alert');
    expect(painel.contains(alerta)).toBe(true);
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    fireEvent.click(within(painel).getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: /ajustar voluntário/i }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro de aprovar um item fica na linha dele, não no modal nem na outra linha', async () => {
    stubFetch([{ url: '/api/escalas/aprovar', method: 'POST', json: { success: false, error: 'Sem permissão.' }, status: 403 }]);
    render(<AprovacoesClient {...props([escala('a1', 'Ana'), escala('a2', 'Bia')])} />);
    const linhaAna = screen.getByText('Ana').closest('.space-y-3') as HTMLElement;
    fireEvent.click(within(linhaAna).getByRole('button', { name: /^aprovar$/i }));
    const alerta = await screen.findByRole('alert');
    expect((screen.getByText('Ana').closest('.space-y-3') as HTMLElement).contains(alerta)).toBe(true);
    expect(within(screen.getByText('Bia').closest('.space-y-3') as HTMLElement).queryByRole('alert')).toBeNull();
  });

  it('o filtro de departamento sobrevive a uma aprovação (sem perder estado)', async () => {
    stubFetch([{ url: '/api/escalas/aprovar', json: { success: true } }]);
    const midia = { departmentId: 'd2', departmentName: 'Mídia' };
    const lista = [escala('a1', 'Ana'), escala('a2', 'Bia', midia), escala('a3', 'Cris', midia)];
    render(<AprovacoesClient {...props(lista)} />);
    fireEvent.change(screen.getByLabelText(/departamento:/i), { target: { value: 'd2' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^aprovar$/i })[0]);
    await screen.findByText('Escala de Bia aprovada');
    expect((screen.getByLabelText(/departamento:/i) as HTMLSelectElement).value).toBe('d2');
    expect(screen.getByText('Cris')).toBeTruthy();
    expect(screen.queryByText('Ana')).toBeNull();
  });

  it('quando acabam as pendências do departamento filtrado, o filtro volta para Todos', async () => {
    stubFetch([{ url: '/api/escalas/aprovar', json: { success: true } }]);
    const lista = [escala('a1', 'Ana'), escala('a2', 'Bia', { departmentId: 'd2', departmentName: 'Mídia' })];
    render(<AprovacoesClient {...props(lista)} />);
    fireEvent.change(screen.getByLabelText(/departamento:/i), { target: { value: 'd2' } });
    fireEvent.click(screen.getByRole('button', { name: /^aprovar$/i }));
    await screen.findByText('Escala de Bia aprovada');
    expect((screen.getByLabelText(/departamento:/i) as HTMLSelectElement).value).toBe('');
    expect(screen.getByText('Ana')).toBeTruthy();
  });

  it('segregação: aviso quando o aprovador é o escalado, sem bloquear', () => {
    render(<AprovacoesClient {...props([escala('a1', 'Eu', { userId: ME })])} />);
    expect(screen.getByText(/Você está nesta escala preliminar/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /^aprovar$/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('/trocas (voluntário): sem aba de aprovação', () => {
  const props = { userId: ME, myFutureAssignments: [], potentialTargets: [], initialSwaps: { solicitadas: [], recebidas: [] } };

  it('só tem Pedidos Recebidos e Minhas Solicitações, com Recebidas aberta', () => {
    render(<TrocasClient {...props} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pedidos Recebidos', 'Minhas Solicitações']);
    expect(screen.queryByText(/aprovações pendentes/i)).toBeNull();
    expect(screen.getByText(/pedidos de troca pendentes para resposta/i)).toBeTruthy();
  });

  it('erro ao responder fica no cartão do pedido; trocar de aba limpa', async () => {
    const recebida = {
      id: 'r1', assignmentId: 'as1', requesterId: 'x', status: 'PENDING_TARGET' as const,
      createdAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z',
      requester: { id: 'x', name: 'Maria', photoUrl: null },
      assignment: { slot: { program: { title: 'Culto' }, department: { name: 'Louvor' }, function: null, title: 'Vocal', startsAt: '2030-01-06T13:00:00.000Z', endsAt: '2030-01-06T15:00:00.000Z' } },
    };
    stubFetch([{ url: '/api/trocas/responder', json: { success: false, error: 'Não foi possível.' }, status: 400 }]);
    render(<TrocasClient {...props} initialSwaps={{ solicitadas: [], recebidas: [recebida] }} />);
    const cartao = screen.getByText('Culto').closest('.card') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: /aceitar troca/i }));
    const alerta = await screen.findByRole('alert');
    expect((screen.getByText('Culto').closest('.card') as HTMLElement).contains(alerta)).toBe(true);
    expect(within(screen.getByText('Culto').closest('.card') as HTMLElement).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /minhas solicitações/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

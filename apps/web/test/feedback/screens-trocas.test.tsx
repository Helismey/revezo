// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import TrocasClient, { type SwapItem } from '@/app/minha-escala/TrocasClient';

beforeEach(() => stubBrowserApis());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const escala = (id: string, programa: string, functionId: string | null = null) => ({
  id,
  programTitle: programa,
  departmentId: 'd1',
  departmentName: 'Mídia',
  functionId,
  functionName: 'Som',
  startsAt: '2030-01-06T13:00:00.000Z',
  endsAt: '2030-01-06T15:00:00.000Z',
});

const colega = (id: string, nome: string, functionIds: string[] = []) => ({
  id,
  name: nome,
  photoUrl: null,
  memberships: [{ departmentId: 'd1', functions: functionIds.map((functionId) => ({ functionId })) }],
});

const fatia = {
  program: { title: 'Culto' },
  department: { name: 'Mídia' },
  function: null,
  title: 'Som',
  startsAt: '2030-01-06T13:00:00.000Z',
  endsAt: '2030-01-06T15:00:00.000Z',
};

const solicitada = (id: string, status: SwapItem['status'] = 'PENDING_TARGET'): SwapItem => ({
  id,
  assignmentId: 'as1',
  requesterId: 'u1',
  status,
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
  targetUser: { id: 't1', name: 'Carlos', photoUrl: null },
  assignment: { slot: fatia },
});

const recebida = (id: string, nome: string): SwapItem => ({
  id,
  assignmentId: 'as9',
  requesterId: 'x',
  status: 'PENDING_TARGET',
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
  requester: { id: 'x', name: nome, photoUrl: null },
  assignment: { slot: fatia },
});

const props = {
  userId: 'u1',
  myFutureAssignments: [escala('a1', 'Culto Domingo'), escala('a2', 'Culto Quarta')],
  potentialTargets: [colega('c1', 'Carlos'), colega('c2', 'Dora')],
  initialSwaps: { solicitadas: [], recebidas: [] },
};

describe('aba Trocas: Pedir troca a partir de ?escala=ID', () => {
  it('sem escala validada, o formulário começa fechado', () => {
    render(<TrocasClient {...props} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('com a escala validada no servidor, o formulário abre já com ela selecionada', () => {
    render(<TrocasClient {...props} initialAssignmentId="a2" />);
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText(/Selecione sua Escala/) as HTMLSelectElement).value).toBe('a2');
  });

  it('enviar sem indicar substituto manda o pedido aberto para a escala escolhida (Enviar é o 3º clique)', async () => {
    const { calls } = stubFetch([
      { url: '/api/trocas/solicitar', json: { success: true } },
      { url: '/api/trocas', method: 'GET', json: { success: true, data: { solicitadas: [], recebidas: [] } } },
    ]);
    render(<TrocasClient {...props} initialAssignmentId="a2" />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Solicitação' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const envio = calls.find((c) => c.url.includes('/solicitar'))!;
    expect(envio.body).toEqual({ assignmentId: 'a2' });
    expect(screen.getByText('Solicitação de troca enviada com sucesso.')).toBeTruthy();
  });

  it('elegibilidade do alvo: só colegas com a função da escala selecionada', () => {
    const comFuncao = {
      ...props,
      myFutureAssignments: [escala('a1', 'Culto', 'f-som')],
      potentialTargets: [colega('c1', 'Carlos', ['f-som']), colega('c2', 'Dora', ['f-luz'])],
    };
    render(<TrocasClient {...comFuncao} initialAssignmentId="a1" />);
    const opcoes = within(screen.getByLabelText(/Substituto Indicado/)).getAllByRole('option').map((o) => o.textContent);
    expect(opcoes).toContain('Carlos');
    expect(opcoes).not.toContain('Dora');
  });
});

describe('aba Trocas: estado e isolamento de erro', () => {
  it('o rascunho do pedido sobrevive ao fechar o formulário e ao trocar de sub-aba', () => {
    render(<TrocasClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Pedir Troca de Escala/ }));
    fireEvent.change(screen.getByLabelText(/Selecione sua Escala/), { target: { value: 'a2' } });
    fireEvent.change(screen.getByLabelText(/Motivo da Troca/), { target: { value: 'Viagem' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('tab', { name: /minhas solicitações/i }));
    fireEvent.click(screen.getByRole('tab', { name: /pedidos recebidos/i }));
    fireEvent.click(screen.getByRole('button', { name: /Pedir Troca de Escala/ }));
    expect((screen.getByLabelText(/Selecione sua Escala/) as HTMLSelectElement).value).toBe('a2');
    expect((screen.getByLabelText(/Motivo da Troca/) as HTMLTextAreaElement).value).toBe('Viagem');
  });

  it('erro do pedido fica dentro do formulário (que continua aberto), não na página', async () => {
    stubFetch([{ url: '/api/trocas/solicitar', status: 400, json: { success: false, error: 'Escala já iniciada.' } }]);
    render(<TrocasClient {...props} initialAssignmentId="a1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Solicitação' }));
    const dialog = screen.getByRole('dialog');
    const alerta = await within(dialog).findByRole('alert');
    expect(alerta.textContent).toContain('Escala já iniciada.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('cancelar solicitação: falha reverte o estado otimista e o erro fica só no cartão, com "Tentar de novo"', async () => {
    stubFetch([{ url: '/api/trocas/cancelar', status: 400, json: { success: false, error: 'Não foi possível cancelar.' } }]);
    render(
      <TrocasClient
        {...props}
        initialTab="solicitadas"
        initialSwaps={{ solicitadas: [solicitada('s1'), solicitada('s2')], recebidas: [] }}
      />,
    );
    const cartao = screen.getAllByText('Culto')[0].closest('.card') as HTMLElement;
    fireEvent.click(within(cartao).getByRole('button', { name: /Cancelar Pedido/ }));
    fireEvent.click(within(cartao).getByRole('button', { name: /Confirmar cancelamento/ }));
    const alerta = await within(cartao).findByRole('alert');
    expect(alerta.textContent).toContain('Não foi possível cancelar.');
    expect(within(cartao).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    // Voltou a "Aguardando colega" (não ficou Cancelada) e o outro cartão não recebeu o erro
    expect(within(cartao).getByText('Aguardando colega')).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('erro ao responder um pedido não aparece no outro; o pedido volta à lista', async () => {
    stubFetch([{ url: '/api/trocas/responder', status: 400, json: { success: false, error: 'Falhou.' } }]);
    render(<TrocasClient {...props} initialSwaps={{ solicitadas: [], recebidas: [recebida('r1', 'Maria'), recebida('r2', 'Joana')] }} />);
    const cartaoMaria = screen.getByText(/Maria/).closest('.card') as HTMLElement;
    fireEvent.click(within(cartaoMaria).getByRole('button', { name: /Aceitar Troca/ }));
    // O cartão sai da lista de forma otimista e volta, com o erro dentro dele, quando a resposta falha
    const alerta = await screen.findByRole('alert');
    const cartaoDepois = screen.getByText(/Maria/).closest('.card') as HTMLElement;
    expect(cartaoDepois.contains(alerta)).toBe(true);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText(/Joana/)).toBeTruthy();
  });
});

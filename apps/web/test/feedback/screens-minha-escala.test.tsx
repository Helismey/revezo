// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis } from './helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/minha-escala',
  useSearchParams: () => new URLSearchParams(),
}));

import { MinhaEscalaClient, type VolunteerAssignmentItem } from '@/app/minha-escala/MinhaEscalaClient';
import { MinhaEscalaAbas } from '@/app/minha-escala/MinhaEscalaAbas';

type Result = { ok: true } | { ok: false; error: string };

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

function item(id: string, status: VolunteerAssignmentItem['status'], title: string, startsInHours = 72): VolunteerAssignmentItem {
  return {
    id,
    status,
    slot: {
      id: `slot-${id}`,
      title: 'Som',
      startsAt: hours(startsInHours),
      endsAt: hours(startsInHours + 2),
      department: { id: 'd1', name: 'Mídia' },
      function: null,
      program: { id: 'p1', title },
    },
  };
}

beforeEach(() => stubBrowserApis());
afterEach(() => cleanup());

const cartao = (titulo: string) => screen.getByText(titulo).closest('.card') as HTMLElement;

describe('minha-escala (feedback por escopo)', () => {
  it('erro ao confirmar fica só no cartão da escala, com "Tentar de novo"; o outro cartão fica limpo', async () => {
    const confirmAction = vi
      .fn<(fd: FormData) => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, error: 'Escala não encontrada.' })
      .mockResolvedValue({ ok: true });
    render(
      <MinhaEscalaClient
        assignments={[item('a', 'PENDING', 'Culto A'), item('b', 'PENDING', 'Culto B')]}
        confirmAction={confirmAction}
        declineAction={vi.fn(async () => ({ ok: true as const }))}
      />,
    );
    fireEvent.click(within(cartao('Culto A')).getByRole('button', { name: /Confirmar presença/ }));
    const alert = await within(cartao('Culto A')).findByRole('alert');
    expect(alert.textContent).toContain('Escala não encontrada.');
    expect(within(cartao('Culto B')).queryByRole('alert')).toBeNull();
    // O erro não aparece fora do cartão (nada de banner global no topo)
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('erro ao desmarcar aparece DENTRO do modal (não atrás dele), mantém o modal aberto e some ao fechar', async () => {
    const declineAction = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({
      ok: false,
      error: 'Esta escala já foi desmarcada.',
    }));
    render(
      <MinhaEscalaClient
        assignments={[item('a', 'CONFIRMED', 'Culto A')]}
        confirmAction={vi.fn(async () => ({ ok: true as const }))}
        declineAction={declineAction}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Desmarcar/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Motivo da ausência/), { target: { value: 'Viagem' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar desmarcação' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('Esta escala já foi desmarcada.');
    expect(declineAction.mock.calls[0][0].get('reason')).toBe('Viagem');
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    // Reabrir não traz o erro antigo de volta
    fireEvent.click(screen.getByRole('button', { name: /Desmarcar/ }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
  });

  it('desmarcar com sucesso fecha o modal; motivo continua obrigatório e urgência (<24h) é marcada', async () => {
    const declineAction = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({ ok: true }));
    render(
      <MinhaEscalaClient
        assignments={[item('a', 'PENDING', 'Culto A', 5)]}
        confirmAction={vi.fn(async () => ({ ok: true as const }))}
        declineAction={declineAction}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Desmarcar/ }));
    const dialog = screen.getByRole('dialog');
    const confirmar = within(dialog).getByRole('button', { name: 'Confirmar desmarcação' }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);
    expect(within(dialog).getByText(/menos de 24 horas/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Motivo da ausência/), { target: { value: 'Doença' } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(declineAction.mock.calls[0][0].get('reason')).toBe('[URGENTE <24H] Doença');
  });
});

describe('abas de minha-escala', () => {
  it('renderiza Escalas, Trocas e Disponibilidade e marca a ativa', () => {
    render(<MinhaEscalaAbas ativa="disponibilidade" naoConfirmadas={0} trocasRecebidas={0} />);
    const abas = screen.getAllByRole('tab');
    expect(abas.map((a) => a.textContent)).toEqual(['Escalas', 'Trocas', 'Disponibilidade']);
    expect(screen.getByRole('tab', { name: 'Disponibilidade' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Escalas' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: 'Disponibilidade' }).getAttribute('href')).toBe(
      '/minha-escala?aba=disponibilidade',
    );
    expect(screen.getByRole('tab', { name: 'Trocas' }).getAttribute('href')).toBe('/minha-escala?aba=trocas');
  });

  it('mostra a pendência (escalas não confirmadas) na aba Escalas', () => {
    render(<MinhaEscalaAbas ativa="escalas" naoConfirmadas={3} trocasRecebidas={0} />);
    expect(within(screen.getByRole('tab', { name: /Escalas/ })).getByText('3')).toBeTruthy();
  });

  it('mostra a pendência (trocas recebidas) na aba Trocas', () => {
    render(<MinhaEscalaAbas ativa="escalas" naoConfirmadas={0} trocasRecebidas={2} />);
    expect(within(screen.getByRole('tab', { name: /Trocas/ })).getByText('2')).toBeTruthy();
  });
});

describe('Pedir troca (aba Escalas)', () => {
  it('leva à aba Trocas com a escala escolhida em ?escala=ID', () => {
    render(
      <MinhaEscalaClient
        assignments={[item('a-1', 'CONFIRMED', 'Culto A', 72)]}
        confirmAction={vi.fn(async () => ({ ok: true as const }))}
        declineAction={vi.fn(async () => ({ ok: true as const }))}
      />,
    );
    expect(screen.getByRole('link', { name: /Pedir Troca/ }).getAttribute('href')).toBe(
      '/minha-escala?aba=trocas&escala=a-1',
    );
  });
});

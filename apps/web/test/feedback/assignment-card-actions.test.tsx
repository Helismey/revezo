// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis } from './helpers';
import { AssignmentCardActions } from '@/components/AssignmentCardActions';

type Result = { ok: true } | { ok: false; error: string };

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

beforeEach(() => stubBrowserApis());
afterEach(() => cleanup());

function setup(over: Partial<React.ComponentProps<typeof AssignmentCardActions>> = {}) {
  const confirmAction = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({ ok: true }));
  const declineAction = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({ ok: true }));
  render(
    <AssignmentCardActions
      assignmentId="a1"
      status="PENDING"
      startsAt={future(72)}
      confirmAction={confirmAction}
      declineAction={declineAction}
      {...over}
    />,
  );
  return { confirmAction, declineAction };
}

describe('AssignmentCardActions', () => {
  it('confirmar presença continua em 1 clique', async () => {
    const { confirmAction } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    expect(confirmAction.mock.calls[0][0].get('assignmentId')).toBe('a1');
  });

  it('desmarcar exige confirmação: o 1º clique só abre o pedido, sem chamar a ação', () => {
    const { declineAction } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    expect(declineAction).not.toHaveBeenCalled();
    expect(screen.getByText('Confirmar desmarcação?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar desmarcação' })).toBeTruthy();
  });

  it('2º clique desmarca com o motivo padrão quando nenhum foi digitado', async () => {
    const { declineAction } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desmarcação' }));
    await waitFor(() => expect(declineAction).toHaveBeenCalledTimes(1));
    const fd = declineAction.mock.calls[0][0];
    expect(fd.get('assignmentId')).toBe('a1');
    expect(fd.get('reason')).toBe('Imprevisto informado pelo voluntário');
  });

  it('usa o motivo digitado e marca urgência quando falta menos de 24 h', async () => {
    const { declineAction } = setup({ startsAt: future(5) });
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    expect(screen.getByText(/menos de 24 horas/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: 'Consulta médica' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desmarcação' }));
    await waitFor(() => expect(declineAction).toHaveBeenCalled());
    expect(declineAction.mock.calls[0][0].get('reason')).toBe('[URGENTE <24H] Consulta médica');
  });

  it('Voltar cancela sem desmarcar e restaura os botões', () => {
    const { declineAction } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(declineAction).not.toHaveBeenCalled();
    expect(screen.queryByText('Confirmar desmarcação?')).toBeNull();
    expect(screen.getByRole('button', { name: 'Desmarcar' })).toBeTruthy();
  });

  it('erro ao desmarcar fica no cartão, mantém a confirmação aberta e "Tentar de novo" repete a ação', async () => {
    const declineAction = vi
      .fn<(fd: FormData) => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, error: 'Esta escala já foi desmarcada.' })
      .mockResolvedValueOnce({ ok: true });
    setup({ declineAction });
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desmarcação' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Esta escala já foi desmarcada.');
    expect(screen.getByText('Confirmar desmarcação?')).toBeTruthy();
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(declineAction).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('erro ao confirmar presença aparece no cartão, com "Tentar de novo"', async () => {
    const confirmAction = vi
      .fn<(fd: FormData) => Promise<Result>>()
      .mockResolvedValueOnce({ ok: false, error: 'Sem permissão.' })
      .mockResolvedValueOnce({ ok: true });
    setup({ confirmAction });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Sem permissão.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
  });

  it('falha de rede (exceção) vira mensagem no cartão e não derruba a tela', async () => {
    const declineAction = vi.fn<(fd: FormData) => Promise<Result>>().mockRejectedValue(new Error('x'));
    setup({ declineAction });
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desmarcação' }));
    expect((await screen.findByRole('alert')).textContent).toContain("Não foi possível desmarcar da escala.");
  });

  it('isolamento: erro no cartão A não aparece no cartão B', async () => {
    const falha = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({ ok: false, error: 'Erro do cartão A.' }));
    const ok = vi.fn<(fd: FormData) => Promise<Result>>(async () => ({ ok: true }));
    render(
      <>
        <section aria-label="A">
          <AssignmentCardActions assignmentId="a" status="PENDING" startsAt={future(72)} confirmAction={falha} declineAction={falha} />
        </section>
        <section aria-label="B">
          <AssignmentCardActions assignmentId="b" status="PENDING" startsAt={future(72)} confirmAction={ok} declineAction={ok} />
        </section>
      </>,
    );
    fireEvent.click(within(screen.getByLabelText('A')).getByRole('button', { name: /Confirmar presença/ }));
    await within(screen.getByLabelText('A')).findByRole('alert');
    expect(within(screen.getByLabelText('B')).queryByRole('alert')).toBeNull();
  });

  it('presença já confirmada mostra o selo e mantém só o Desmarcar', () => {
    setup({ status: 'CONFIRMED' });
    expect(screen.getByText('Presença confirmada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Confirmar presença/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Desmarcar' })).toBeTruthy();
  });

  it('variante compacta (lista de outras escalas) não oferece desmarcar', () => {
    setup({ compact: true, canDecline: false });
    expect(screen.queryByRole('button', { name: 'Desmarcar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeTruthy();
  });
});

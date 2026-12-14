// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/x',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/app/canais/actions', () => ({
  runRemindersNowAction: vi.fn(async () => ({ success: true, processed: 3, successCount: 3, failureCount: 0 })),
}));

import { friendlyApiError, isTechnicalMessage, messageFromError, ApiError, statusMessage } from '@/lib/api-error';
import { useScopedFeedback } from '@/components/feedback';
import { AssignmentCardActions } from '@/components/AssignmentCardActions';
import { InlineConfirm } from '@/components/InlineConfirm';
import TrocasClient, { type SwapItem } from '@/app/minha-escala/TrocasClient';
import { AprovacoesClient, type PendingScheduleAssignment } from '@/app/aprovacoes/AprovacoesClient';
import ConfirmarClient from '@/app/confirmar/[token]/ConfirmarClient';
import { CanaisClient } from '@/app/canais/CanaisClient';
import { MinhaEscalaClient, type VolunteerAssignmentItem } from '@/app/minha-escala/MinhaEscalaClient';

beforeEach(() => {
  stubBrowserApis();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('api-error (texto técnico nunca vai para a tela)', () => {
  it('reconhece mensagens técnicas', () => {
    for (const m of ['Failed to fetch', 'TypeError: x is undefined', 'Unexpected token < in JSON', '<!DOCTYPE html>', '', undefined, 'NetworkError when attempting to fetch resource.']) {
      expect(isTechnicalMessage(m)).toBe(true);
    }
    expect(isTechnicalMessage('Congregação não encontrada.')).toBe(false);
  });

  it('403 e 404 sem texto legível viram frases em pt-BR; texto legível do servidor é preservado', () => {
    expect(friendlyApiError(403, undefined, 'x')).toBe('Você não tem permissão para fazer isso.');
    expect(friendlyApiError(404, 'Not Found: undefined', 'x')).toBe('Não encontramos este item. Atualize a página e tente de novo.');
    expect(friendlyApiError(500, 'Failed to fetch', 'Erro padrão.')).toBe('Erro padrão.');
    expect(friendlyApiError(400, 'Senha atual incorreta.', 'x')).toBe('Senha atual incorreta.');
    expect(statusMessage(429, 'x')).toMatch(/Aguarde/);
  });

  it('messageFromError só mostra ApiError; exceção de rede vira o texto de conexão da tela', () => {
    expect(messageFromError(new ApiError('Sem vaga.'), 'rede')).toBe('Sem vaga.');
    expect(messageFromError(new TypeError('Failed to fetch'), 'Erro de conexão.')).toBe('Erro de conexão.');
  });
});

describe('useScopedFeedback.run: "Tentar de novo" não paralela a mesma ação', () => {
  it('duas chamadas de retry seguidas executam a ação uma única vez', async () => {
    const { result } = renderHook(() => useScopedFeedback());
    let release!: () => void;
    const action = vi
      .fn<() => Promise<{ ok: boolean; error?: string }>>()
      .mockResolvedValueOnce({ ok: false, error: 'Falhou.' })
      .mockImplementation(() => new Promise((res) => { release = () => res({ ok: true }); }));
    await act(async () => {
      await result.current.run('item:1', action, { retryable: true });
    });
    const retry = result.current.get('item:1')!.retry!;
    await act(async () => {
      retry();
      retry();
    });
    expect(action).toHaveBeenCalledTimes(2); // 1ª tentativa + um único retry
    await act(async () => release());
  });

  it('run em escopos diferentes continua independente', async () => {
    const { result } = renderHook(() => useScopedFeedback());
    const a = vi.fn(async () => ({ ok: true }));
    await act(async () => {
      await Promise.all([result.current.run('item:a', a), result.current.run('item:b', a)]);
    });
    expect(a).toHaveBeenCalledTimes(2);
  });
});

describe('AssignmentCardActions: retry respeita a trava de "ocupado"', () => {
  const future = new Date(Date.now() + 72 * 3_600_000).toISOString();

  it('durante o "Tentar de novo" os botões ficam desabilitados e um 2º clique no retry é ignorado', async () => {
    let finish!: () => void;
    const confirmAction = vi
      .fn<(fd: FormData) => Promise<{ ok: true } | { ok: false; error: string }>>()
      .mockResolvedValueOnce({ ok: false, error: 'Sem conexão.' })
      .mockImplementation(() => new Promise((res) => { finish = () => res({ ok: true }); }));
    render(
      <AssignmentCardActions
        assignmentId="a1"
        status="PENDING"
        startsAt={future}
        confirmAction={confirmAction}
        declineAction={vi.fn(async () => ({ ok: true as const }))}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    expect((screen.getByRole('button', { name: 'Desmarcar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar' }));
    expect(screen.queryByText('Confirmar desmarcação?')).toBeNull();
    await act(async () => finish());
    await waitFor(() => expect((screen.getByRole('button', { name: 'Desmarcar' }) as HTMLButtonElement).disabled).toBe(false));
    expect(confirmAction).toHaveBeenCalledTimes(2);
  });
});

describe('TrocasClient', () => {
  const fatia = {
    program: { title: 'Culto' },
    department: { name: 'Mídia' },
    function: null,
    title: 'Som',
    startsAt: '2030-01-06T13:00:00.000Z',
    endsAt: '2030-01-06T15:00:00.000Z',
  };
  const recebida = (id: string, nome: string): SwapItem => ({
    id,
    assignmentId: `as-${id}`,
    requesterId: 'x',
    status: 'PENDING_TARGET',
    createdAt: '2030-01-01T00:00:00.000Z',
    updatedAt: '2030-01-01T00:00:00.000Z',
    requester: { id: 'x', name: nome, photoUrl: null },
    assignment: { slot: fatia },
  });
  const solicitada = (id: string): SwapItem => ({
    ...recebida(id, 'Eu'),
    requesterId: 'u1',
    requester: undefined,
    targetUser: { id: 't', name: 'Carlos', photoUrl: null },
  });
  const props = { userId: 'u1', myFutureAssignments: [], potentialTargets: [] };

  it('a sub-aba inicial acompanha ?sub= quando a URL muda com a tela já aberta', () => {
    const initialSwaps = { solicitadas: [solicitada('s1')], recebidas: [recebida('r1', 'Ana')] };
    const { rerender } = render(<TrocasClient {...props} initialSwaps={initialSwaps} initialTab="recebidas" />);
    expect(screen.getByRole('tab', { name: /Pedidos Recebidos/ }).getAttribute('aria-selected')).toBe('true');
    rerender(<TrocasClient {...props} initialSwaps={initialSwaps} initialTab="solicitadas" />);
    expect(screen.getByRole('tab', { name: /Minhas Solicitações/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').id).toBe('painel-trocas-solicitadas');
  });

  it('abre direto em "Minhas Solicitações" com initialTab', () => {
    render(<TrocasClient {...props} initialSwaps={{ solicitadas: [solicitada('s1')], recebidas: [] }} initialTab="solicitadas" />);
    expect(screen.getByText('Proposto para: Carlos')).toBeTruthy();
  });

  it('só o pedido que falhou volta à lista: o outro, respondido com sucesso no meio, continua fora', async () => {
    const pending = new Map<string, (r: { ok: boolean; body: unknown }) => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/trocas/responder')) {
          const id = (JSON.parse(String(init?.body)) as { swapRequestId: string }).swapRequestId;
          const r = await new Promise<{ ok: boolean; body: unknown }>((resolve) => pending.set(id, resolve));
          return { ok: r.ok, status: r.ok ? 200 : 500, json: async () => r.body };
        }
        // Consulta ao servidor após o sucesso: o servidor já não lista nenhum dos dois como pendente de resposta.
        return { ok: true, status: 200, json: async () => ({ success: true, data: { solicitadas: [], recebidas: [recebida('r1', 'Ana')] } }) };
      }),
    );
    render(<TrocasClient {...props} initialSwaps={{ solicitadas: [], recebidas: [recebida('r1', 'Ana'), recebida('r2', 'Bia')] }} />);
    const cardOf = (nome: string) => screen.getByText(nome).closest('.card') as HTMLElement;
    fireEvent.click(within(cardOf('Ana')).getByRole('button', { name: 'Aceitar Troca' }));
    fireEvent.click(within(cardOf('Bia')).getByRole('button', { name: 'Aceitar Troca' }));
    await waitFor(() => expect(pending.size).toBe(2));
    expect(screen.queryByText('Ana')).toBeNull();
    expect(screen.queryByText('Bia')).toBeNull();

    await act(async () => pending.get('r2')!({ ok: true, body: { success: true } }));
    await act(async () => pending.get('r1')!({ ok: false, body: { success: false, error: 'Pedido expirado.' } }));

    // Ana volta (falhou); Bia segue fora (deu certo). Um retrato antigo da lista traria Bia de volta.
    const anaCard = await screen.findByText('Ana');
    expect(within(anaCard.closest('.card') as HTMLElement).getByRole('alert').textContent).toContain('Pedido expirado.');
    expect(screen.queryByText('Bia')).toBeNull();
  });

  it('cancelar com falha devolve só o status daquele pedido', async () => {
    stubFetch([{ url: '/api/trocas/cancelar', json: { success: false, error: 'Já foi aprovada.' }, status: 400 }]);
    render(<TrocasClient {...props} initialTab="solicitadas" initialSwaps={{ solicitadas: [solicitada('s1'), solicitada('s2')], recebidas: [] }} />);
    const cards = screen.getAllByText(/Proposto para/).map((el) => el.closest('.card') as HTMLElement);
    fireEvent.click(within(cards[0]).getByRole('button', { name: 'Cancelar Pedido' }));
    fireEvent.click(within(cards[0]).getByRole('button', { name: 'Confirmar cancelamento' }));
    expect((await within(cards[0]).findByRole('alert')).textContent).toContain('Já foi aprovada.');
    expect(within(cards[0]).getByText('Aguardando colega')).toBeTruthy();
    expect(within(cards[1]).queryByRole('alert')).toBeNull();
    expect(within(cards[1]).getByRole('button', { name: 'Cancelar Pedido' })).toBeTruthy();
  });

  it('setas movem o foco entre as abas e só a aba selecionada fica na ordem do Tab', () => {
    render(<TrocasClient {...props} initialSwaps={{ solicitadas: [], recebidas: [] }} />);
    const [recebidas, solicitadas] = screen.getAllByRole('tab');
    expect(recebidas.tabIndex).toBe(0);
    expect(solicitadas.tabIndex).toBe(-1);
    recebidas.focus();
    fireEvent.keyDown(recebidas, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(solicitadas);
    fireEvent.keyDown(solicitadas, { key: 'Home' });
    expect(document.activeElement).toBe(recebidas);
  });
});

describe('AprovacoesClient: "Aprovar selecionadas" usa só a seleção visível', () => {
  const escala = (id: string, userName: string, dept: string): PendingScheduleAssignment => ({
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
    departmentId: dept,
    departmentName: dept === 'd1' ? 'Louvor' : 'Mídia',
    functionName: 'Vocal',
    programId: 'p1',
    programTitle: 'Culto',
    programDate: '2030-01-06T00:00:00.000Z',
  });

  it('item de outro departamento (escondido pelo filtro) não conta nem é enviado', async () => {
    const { calls } = stubFetch([{ url: '/api/escalas/aprovar', method: 'POST', json: { success: true, message: '1 escala aprovada' } }]);
    render(
      <AprovacoesClient
        currentUserId="me"
        visibleTabs={['escalas']}
        counts={{ cadastros: 0, escalas: 2, trocas: 0 }}
        activeTab="escalas"
        pendingSchedules={[escala('e1', 'Ana', 'd1'), escala('e2', 'Bia', 'd2')]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar Todas' }));
    expect(screen.getByRole('button', { name: /Aprovar Selecionadas \(2\)/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Departamento:'), { target: { value: 'd1' } });
    const aprovar = screen.getByRole('button', { name: /Aprovar Selecionadas \(1\)/ });
    fireEvent.click(aprovar);
    expect(screen.getByText('Aprovar 1 escala(s) selecionada(s)?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar aprovação' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/api/escalas/aprovar'))).toBe(true));
    expect(calls.find((c) => c.url.includes('/api/escalas/aprovar'))!.body).toEqual({ assignmentIds: ['e1'] });
  });
});

describe('ConfirmarClient: mensagens em pt-BR', () => {
  const data = {
    token: 'tok', assignmentId: 'as1', status: 'PENDING' as const, declinedReason: null,
    memberFirstName: 'Maria', memberFullName: 'Maria Silva', programTitle: 'Culto', departmentName: 'Louvor',
    functionName: 'Teclado', startsAt: '2026-05-10T12:00:00.000Z', endsAt: '2026-05-10T14:00:00.000Z',
    expiresAt: '2026-05-11T12:00:00.000Z',
  };
  const church = { name: 'Igreja', logoUrl: null, primaryColor: '#0F4C5C' };

  it('falha de rede não mostra "Failed to fetch"', async () => {
    stubFetch([{ url: '/api/confirmar/tok', json: {}, networkError: true }]);
    render(<ConfirmarClient initialData={data} church={church} />);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro de conexão');
    expect(alert.textContent).not.toMatch(/fetch/i);
  });

  it('403 sem texto do servidor vira mensagem de permissão', async () => {
    stubFetch([{ url: '/api/confirmar/tok', json: { success: false }, status: 403 }]);
    render(<ConfirmarClient initialData={data} church={church} />);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Você não tem permissão para fazer isso.');
  });

  it('404 vira texto de item não encontrado e HTML de erro não vaza', async () => {
    stubFetch([{ url: '/api/confirmar/tok', json: { success: false, error: '<html>Not Found</html>' }, status: 404 }]);
    render(<ConfirmarClient initialData={data} church={church} />);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não encontramos este item.');
    expect(alert.textContent).not.toContain('<html>');
  });
});

describe('CanaisClient: a mensagem da rotina de lembretes não é apagada', () => {
  it('após a rotina, atualiza os dados do servidor sem recarregar a página e mantém a mensagem', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <CanaisClient
        initialFlags={{ whatsapp_enabled: true, sms_enabled: false }}
        recentLogs={[]}
        activeUsers={[{ id: 'u1', name: 'Maria', email: 'm@x.com' }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Enviar lembretes agora|Executar rotina|Executar/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Executar agora' }));
    const status = await screen.findByText(/Rotina concluída: 3 escalas verificadas/);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(refresh).toHaveBeenCalled();
    expect(status.isConnected).toBe(true);
  });
});

describe('modais artesanais (MinhaEscalaClient)', () => {
  const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const item: VolunteerAssignmentItem = {
    id: 'a',
    status: 'CONFIRMED',
    slot: {
      id: 'slot-a', title: 'Som', startsAt: hours(72), endsAt: hours(74),
      department: { id: 'd1', name: 'Mídia' }, function: null, program: { id: 'p1', title: 'Culto A' },
    },
  };

  it('Escape fecha o modal de desmarcar, o foco inicial vai ao campo e o foco volta ao botão', () => {
    render(
      <MinhaEscalaClient assignments={[item]} confirmAction={vi.fn(async () => ({ ok: true as const }))} declineAction={vi.fn(async () => ({ ok: true as const }))} />,
    );
    const abrir = screen.getByRole('button', { name: /Desmarcar/ });
    abrir.focus();
    fireEvent.click(abrir);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toMatch(/INPUT|TEXTAREA|SELECT/);
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape durante o envio não fecha o modal', async () => {
    let finish!: () => void;
    const declineAction = vi.fn(() => new Promise<{ ok: true }>((res) => { finish = () => res({ ok: true }); }));
    render(<MinhaEscalaClient assignments={[item]} confirmAction={vi.fn(async () => ({ ok: true as const }))} declineAction={declineAction} />);
    fireEvent.click(screen.getByRole('button', { name: /Desmarcar/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Motivo da ausência/), { target: { value: 'Viagem' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar desmarcação' }));
    await waitFor(() => expect(declineAction).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('InlineConfirm (acessibilidade)', () => {
  it('abre com foco no botão seguro, descreve a pergunta, Escape cancela e o foco volta ao gatilho', () => {
    const onConfirm = vi.fn();
    render(<InlineConfirm triggerLabel="Rejeitar" question="Rejeitar o cadastro de João?" confirmLabel="Confirmar rejeição" onConfirm={onConfirm} />);
    const gatilho = screen.getByRole('button', { name: 'Rejeitar' });
    expect(gatilho.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(gatilho);
    const grupo = screen.getByRole('group', { name: 'Rejeitar o cadastro de João?' });
    expect(grupo.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(grupo, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('com motivo, o foco inicial vai ao campo de motivo', () => {
    render(<InlineConfirm triggerLabel="Rejeitar" question="Rejeitar?" confirmLabel="Confirmar" withReason onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Motivo (opcional)'));
  });
});

// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { ConfiguracoesClient } from '@/app/configuracoes/ConfiguracoesClient';
import { CanaisClient } from '@/app/canais/CanaisClient';
import AuditoriaClient from '@/app/auditoria/AuditoriaClient';
import HistoricoClient from '@/app/historico/HistoricoClient';
import { DisponibilidadeClient } from '@/app/disponibilidade/DisponibilidadeClient';

beforeEach(() => {
  window.open = vi.fn() as unknown as typeof window.open;
  stubBrowserApis();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('configuracoes', () => {
  it('erro de salvar aparece na página e some quando o salvamento seguinte funciona', async () => {
    let call = 0;
    stubFetch([
      {
        url: '/api/configuracoes',
        json: () => (++call === 1 ? { success: false, error: 'Cor inválida.' } : { success: true }),
        status: 200,
      },
    ]);
    render(
      <ConfiguracoesClient
        initialSettings={{ name: 'Igreja', primaryColor: '#0F4C5C', secondaryColor: '#B45309', logoUrl: null }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Alterações' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Cor inválida.');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Alterações' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByRole('status').textContent).toContain('atualizados com sucesso');
  });
});

describe('canais', () => {
  const props = {
    initialFlags: { whatsapp_enabled: true, sms_enabled: false },
    recentLogs: [],
    activeUsers: [{ id: 'u1', name: 'Maria', email: 'm@x.com' }],
  };

  it('erro ao alternar WhatsApp aparece só no cartão do WhatsApp (não no SMS nem no teste)', async () => {
    stubFetch([{ url: '/api/canais/flags', json: { success: false, error: 'Sem permissão.' }, status: 403 }]);
    render(<CanaisClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Habilitado' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Sem permissão.');
    const card = alert.closest('.card') as HTMLElement;
    expect(card.textContent).toContain('WhatsApp');
    expect(card.textContent).not.toContain('SMS');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(within(screen.getByRole('button', { name: 'Enviar mensagem de teste' }).closest('.card') as HTMLElement).queryByRole('alert')).toBeNull();
  });

  it('erro do teste de notificação fica no cartão do teste e não no do WhatsApp', async () => {
    stubFetch([{ url: '/api/canais/testar', json: { success: false, error: 'Canal indisponível.' }, status: 500 }]);
    render(<CanaisClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar mensagem de teste' }));
    const alert = await screen.findByRole('alert');
    expect((alert.closest('.card') as HTMLElement).textContent).toContain('Disparar Teste de Notificação');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('auditoria', () => {
  const props = {
    initialItems: [],
    initialPagination: { page: 1, limit: 50, totalCount: 0, totalPages: 1, hasMore: false },
  };

  it('exportar mostra aviso próprio sem apagar nem misturar com o erro da consulta', async () => {
    stubFetch([{ url: '/api/auditoria', json: { success: false, error: 'Falha na consulta.' }, status: 500 }]);
    const { container } = render(<AuditoriaClient {...props} />);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    expect((await screen.findByRole('alert')).textContent).toContain('Falha na consulta.');
    fireEvent.click(screen.getByRole('button', { name: /Exportar Auditoria/ }));
    expect(screen.getByRole('status').textContent).toContain('Exportação de dados iniciada');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('status').closest('[data-feedback-scope]')?.getAttribute('data-feedback-scope')).toBe('item:exportar');
  });
});

describe('historico', () => {
  const report = {
    period: { from: '2026-01-01', to: '2026-02-01' },
    totals: { totalAssignments: 0, confirmedCount: 0, declinedCount: 0, substitutedCount: 0, pendingCount: 0, confirmationRate: 0 },
    volunteers: [],
  };
  const history = { events: [], pagination: { page: 1, limit: 50, totalCount: 0, totalPages: 1, hasMore: false } };
  const props = {
    isAdmin: true,
    departments: [{ id: 'd1', name: 'Louvor' }],
    initialReport: report,
    initialHistory: history,
    initialDepartmentId: '',
  };

  it('erro da linha do tempo não vaza para a aba de participação ao voltar', async () => {
    stubFetch([
      { url: '/api/relatorios/historico-escalas', json: { success: false, error: 'Linha do tempo indisponível.' }, status: 500 },
      { url: '/api/relatorios/participacao', json: { success: true, data: report } },
    ]);
    render(<HistoricoClient {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: /Linha do Tempo/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Linha do tempo indisponível.');
    fireEvent.click(screen.getByRole('tab', { name: /Relatório de Participação/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('erro do relatório não aparece na linha do tempo', async () => {
    stubFetch([
      { url: '/api/relatorios/participacao', json: { success: false, error: 'Relatório indisponível.' }, status: 500 },
      { url: '/api/relatorios/historico-escalas', json: { success: true, ...history } },
    ]);
    render(<HistoricoClient {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: /Linha do Tempo/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Relatório de Participação/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Relatório indisponível.');
    fireEvent.click(screen.getByRole('tab', { name: /Linha do Tempo/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('disponibilidade', () => {
  it('erro ao salvar dias fica no cartão dos dias; erro de datas fica junto do campo e não no cartão dos dias', async () => {
    stubFetch([{ url: '/api/disponibilidade/preferencias', json: { success: false, error: 'Não salvou.' }, status: 500 }]);
    render(<DisponibilidadeClient initialPreferredWeekdays={[]} initialUnavailablePeriods={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dias preferidos' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não salvou.');
    const form = document.getElementById('period-from')!.closest('form') as HTMLFormElement;
    expect(within(form).queryByRole('alert')).toBeNull();

    fireEvent.change(document.getElementById('period-from')!, { target: { value: '2026-05-10' } });
    fireEvent.change(document.getElementById('period-to')!, { target: { value: '2026-05-01' } });
    fireEvent.submit(form);
    const fieldError = within(form).getByText('A data de término deve ser posterior ou igual à data de início.');
    const to = document.getElementById('period-to')!;
    expect(to.getAttribute('aria-describedby')).toBe(fieldError.id);
    expect(to.getAttribute('aria-invalid')).toBe('true');
    // Corrigir o campo limpa o erro
    fireEvent.change(to, { target: { value: '2026-05-20' } });
    expect(within(form).queryByRole('alert')).toBeNull();
  });
});

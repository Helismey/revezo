// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

const replace = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams('programa=p2'),
}));
vi.mock('@/components/SchedulePrintModal', () => ({ SchedulePrintModal: () => null }));

import { EscalasTabs } from '@/app/escalas/EscalasTabs';
import type { AvailableVolunteer, SerializedProgram } from '@/app/escalas/EscalasClient';
import type { OpenSlotSuggestion } from '@revezo/db';

beforeEach(() => {
  stubBrowserApis();
  replace.mockClear();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FUTURE = '2099-01-10T13:00:00.000Z';
const FUTURE_END = '2099-01-10T14:00:00.000Z';

const slot = (id: string, title: string, assignments: SerializedProgram['slots'][number]['assignments'] = []) => ({
  id,
  title,
  departmentId: 'd1',
  departmentName: 'Louvor',
  functionId: null,
  functionName: null,
  startsAt: FUTURE,
  endsAt: FUTURE_END,
  requiredCount: 1,
  assignments,
});

const programs: SerializedProgram[] = [
  { id: 'p1', title: 'Culto de Domingo', date: FUTURE, slots: [slot('s1', 'Abertura'), slot('s2', 'Pregação')] },
  {
    id: 'p2',
    title: 'Culto de Quarta',
    date: '2099-01-14T22:00:00.000Z',
    slots: [slot('s3', 'Oração', [{ id: 'a1', userId: 'u9', userName: 'Joana', status: 'CONFIRMED' }])],
  },
];

const volunteers: AvailableVolunteer[] = [
  { id: 'u1', name: 'Maria', departmentIds: ['d1'], functionIds: [], availabilities: [] },
];

const vaga = (slotId: string, slotTitle: string, dept = ['d1', 'Louvor']): OpenSlotSuggestion => ({
  slotId,
  slotTitle,
  programId: 'p1',
  programTitle: 'Culto de Domingo',
  departmentId: dept[0],
  departmentName: dept[1],
  functionId: null,
  functionName: null,
  startsAt: FUTURE,
  endsAt: FUTURE_END,
  requiredCount: 1,
  currentAssignmentsCount: 0,
  declinedAssignments: [],
  suggestedCandidates: [{ userId: 'u1', userName: 'Maria', assignmentsLast60Days: 0 }],
});

function renderTabs(over: Partial<React.ComponentProps<typeof EscalasTabs>> = {}) {
  const props: React.ComponentProps<typeof EscalasTabs> = {
    aba: 'montagem',
    programs,
    volunteers,
    openSlots: null,
    vagasAbertasCount: 2,
    canManageAll: true,
    managedDepartmentIds: [],
    initialProgramId: 'p1',
    ...over,
  };
  return render(<EscalasTabs {...props} />);
}

const slotCard = (title: string) =>
  screen.getByText(title, { selector: 'span' }).closest('.card') as HTMLElement;
const scopes = () => Array.from(document.querySelectorAll('[data-feedback-scope]')).map((e) => e.getAttribute('data-feedback-scope'));

async function abrirFormulario(title: string) {
  fireEvent.click(within(slotCard(title)).getByRole('button', { name: /Escalar voluntário/ }));
  const select = within(slotCard(title)).getAllByRole('combobox')[0];
  fireEvent.change(select, { target: { value: 'u1' } });
}

describe('escalas: aba Montagem', () => {
  it('erro de atribuir fica no cartão da parte e não vaza para outra parte nem para o topo', async () => {
    stubFetch([{ url: '/api/escalas/atribuir', json: { success: false, error: 'Conflito de horário.' }, status: 409 }]);
    renderTabs();
    await abrirFormulario('Abertura');
    fireEvent.click(within(slotCard('Abertura')).getByRole('button', { name: /Confirmar escala/ }));
    const alert = await screen.findByRole('alert');
    expect(slotCard('Abertura').contains(alert)).toBe(true);
    expect(within(slotCard('Pregação')).queryByRole('alert')).toBeNull();
    expect(scopes()).toEqual(['item:slot-s1']);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('sucesso nomeia o voluntário e a parte, no cartão da parte', async () => {
    stubFetch([{ url: '/api/escalas/atribuir', json: { success: true } }]);
    renderTabs();
    await abrirFormulario('Pregação');
    fireEvent.click(within(slotCard('Pregação')).getByRole('button', { name: /Confirmar escala/ }));
    const status = await screen.findByText('Maria escalado(a) em Pregação.');
    expect(slotCard('Pregação').contains(status)).toBe(true);
    expect(refresh).toHaveBeenCalled();
  });

  it('erro da prévia fica dentro do modal, que continua aberto com Tentar de novo', async () => {
    stubFetch([{ url: '/api/escalas/gerar-preview', json: { success: false, error: 'Sem candidatos.' }, status: 422 }]);
    renderTabs();
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala Automática/ }));
    const dialog = await screen.findByRole('dialog');
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('Sem candidatos.');
    expect(within(dialog).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(scopes()).toEqual(['modal:previa']);
    // Fechar limpa o erro: reabrir não mostra o antigo (a nova chamada é que decide).
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(scopes()).toEqual([]);
  });

  it('erro de remover aparece na linha do voluntário, com o diálogo fechado', async () => {
    stubFetch([{ url: '/api/escalas/remover', json: { success: false, error: 'Não permitido.' }, status: 403 }]);
    renderTabs({ initialProgramId: 'p2' });
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    const confirmDialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(scopes()).toEqual(['item:assignment-a1']));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não permitido.');
    expect(alert.closest('.space-y-2')?.textContent).toContain('Joana');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('trocar de programa limpa as mensagens; programa inicial vem de initialProgramId', async () => {
    stubFetch([{ url: '/api/escalas/atribuir', json: { success: false, error: 'Falhou.' }, status: 500 }]);
    renderTabs();
    expect((screen.getByLabelText(/Selecione o Programa/) as HTMLSelectElement).value).toBe('p1');
    await abrirFormulario('Abertura');
    fireEvent.click(within(slotCard('Abertura')).getByRole('button', { name: /Confirmar escala/ }));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByLabelText(/Selecione o Programa/), { target: { value: 'p2' } });
    expect(scopes()).toEqual([]);
  });
});

describe('escalas: aba Vagas abertas', () => {
  const vagas = [vaga('v1', 'Abertura'), vaga('v2', 'Pregação', ['d2', 'Mídia'])];

  it('erro de escalar agora fica na vaga e não vaza para outra vaga', async () => {
    stubFetch([
      { url: '/api/escalas/atribuir', json: (b: any) => (b.slotId === 'v1' ? { success: false, error: 'Indisponível.' } : { success: true }), status: 200 },
    ]);
    // a rota acima responde 200 com success false; o componente trata ambos
    renderTabs({ aba: 'vagas', openSlots: vagas });
    const cards = document.querySelectorAll('#painel-vagas .card.space-y-4');
    fireEvent.click(within(cards[0] as HTMLElement).getByRole('button', { name: 'Escalar agora' }));
    const alert = await screen.findByRole('alert');
    expect(cards[0].contains(alert)).toBe(true);
    expect(within(cards[1] as HTMLElement).queryByRole('alert')).toBeNull();
    expect(scopes()).toEqual(['item:vaga-v1']);
  });

  it('sucesso: nomeia voluntário e parte, atualiza a lista local e mantém o filtro', async () => {
    stubFetch([{ url: '/api/escalas/atribuir', json: { success: true } }]);
    renderTabs({ aba: 'vagas', openSlots: vagas });
    fireEvent.change(screen.getByLabelText(/Filtrar por departamento/), { target: { value: 'd1' } });
    expect(screen.queryByText(/Culto de Domingo — Pregação/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Escalar agora' }));
    await screen.findByText('Maria escalado(a) em Abertura.');
    // a vaga ficou completa e saiu da lista; a mensagem fica no topo da aba
    expect(screen.queryByText(/Culto de Domingo — Abertura/)).toBeNull();
    expect((screen.getByLabelText(/Filtrar por departamento/) as HTMLSelectElement).value).toBe('d1');
    expect(refresh).toHaveBeenCalled();
    expect(scopes()).toEqual(['pagina']);
  });

  it('o estado local acompanha a nova lista do servidor (router.refresh)', () => {
    const { rerender } = renderTabs({ aba: 'vagas', openSlots: vagas });
    expect(screen.getAllByRole('button', { name: 'Escalar agora' })).toHaveLength(2);
    rerender(
      <EscalasTabs
        aba="vagas"
        programs={programs}
        volunteers={volunteers}
        openSlots={[vagas[0]]}
        vagasAbertasCount={1}
        canManageAll
        managedDepartmentIds={[]}
        initialProgramId="p1"
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Escalar agora' })).toHaveLength(1);
  });

  it('sem dados ainda (aba recém-aberta) mostra o carregamento, não a lista vazia', () => {
    renderTabs({ aba: 'vagas', openSlots: null });
    expect(screen.getByText('Carregando vagas abertas...')).toBeTruthy();
    expect(screen.queryByText('Nenhuma vaga aberta no momento')).toBeNull();
  });
});

describe('escalas: troca de abas', () => {
  it('limpa as mensagens e grava ?aba= na URL, preservando os demais parâmetros', async () => {
    stubFetch([{ url: '/api/escalas/atribuir', json: { success: false, error: 'Falhou.' }, status: 500 }]);
    renderTabs({ aba: 'montagem' });
    await abrirFormulario('Abertura');
    fireEvent.click(within(slotCard('Abertura')).getByRole('button', { name: /Confirmar escala/ }));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('tab', { name: /Vagas abertas/ }));
    expect(replace).toHaveBeenCalledWith('/escalas?programa=p2&aba=vagas', { scroll: false });
    await waitFor(() => expect(scopes()).toEqual([]));
    expect(screen.getByRole('tab', { name: /Vagas abertas/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('preserva programa selecionado, parte aberta e prévia ao ir e voltar', async () => {
    stubFetch([
      {
        url: '/api/escalas/gerar-preview',
        json: {
          success: true,
          data: {
            proposals: [
              { slotId: 's1', slotTitle: 'Abertura', startsAt: FUTURE, endsAt: FUTURE_END, candidate: { id: 'u1', name: 'Maria' }, reason: 'Menos escalas' },
            ],
            unfilledSlots: [],
            totalFilled: 1,
          },
        },
      },
    ]);
    renderTabs();
    fireEvent.change(screen.getByLabelText(/Selecione o Programa/), { target: { value: 'p1' } });
    await abrirFormulario('Pregação');
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala Automática/ }));
    await screen.findByText('Escalas Sugeridas para Atribuição');

    // modal aberto no meio do caminho: a aba some e volta, o estado continua
    fireEvent.click(screen.getByRole('tab', { name: /Vagas abertas/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Montagem/ }));
    expect((screen.getByLabelText(/Selecione o Programa/) as HTMLSelectElement).value).toBe('p1');
    expect(within(slotCard('Pregação')).getByRole('button', { name: 'Fechar' })).toBeTruthy();
    expect(screen.getByText('Escalas Sugeridas para Atribuição')).toBeTruthy();
  });
});

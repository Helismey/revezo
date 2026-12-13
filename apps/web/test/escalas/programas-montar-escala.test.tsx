// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from '../feedback/helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { ProgramasClient } from '@/app/programas/ProgramasClient';

beforeEach(() => stubBrowserApis());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const programs = [
  { id: 'p1', title: 'Culto A', date: '2026-05-10T12:00:00.000Z', departments: [], slotsCount: 2, canBuildSchedule: true },
  { id: 'p2', title: 'Culto B', date: '2026-05-17T12:00:00.000Z', departments: [], slotsCount: 1, canBuildSchedule: false },
  { id: 'p/3', title: 'Culto C', date: '2026-05-24T12:00:00.000Z', departments: [], slotsCount: 1, canBuildSchedule: true },
];
const base = { programs, departments: [{ id: 'd1', name: 'Louvor', functions: [] }], canManage: true };

const linksMontar = () =>
  screen.queryAllByRole('link', { name: 'Montar escala' }).map((a) => a.getAttribute('href'));

describe('programas: Montar escala', () => {
  it('mostra o botão só nos programas em que o servidor liberou, levando a /escalas?programa=ID', () => {
    render(<ProgramasClient {...base} canBuildSchedule />);
    expect(linksMontar()).toEqual(['/escalas?programa=p1', '/escalas?programa=p%2F3']);
  });

  it('quem não pode montar escala (ex.: sem permissão) não vê nenhum botão', () => {
    render(
      <ProgramasClient
        {...base}
        programs={programs.map((p) => ({ ...p, canBuildSchedule: false }))}
        canBuildSchedule={false}
      />,
    );
    expect(linksMontar()).toEqual([]);
  });

  it('gestor sem permissão de criar programa ainda vê o botão nos programas dos seus departamentos', () => {
    render(<ProgramasClient {...base} canManage={false} canBuildSchedule />);
    expect(linksMontar()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Clonar programa/ })).toBeNull();
  });

  it('depois de clonar, oferece Montar escala do programa novo', async () => {
    stubFetch([{ url: '/api/programas/clonar', json: { success: true, programId: 'novo-1' } }]);
    render(<ProgramasClient {...base} canBuildSchedule />);
    fireEvent.click(screen.getAllByRole('button', { name: /Clonar programa/ })[0]);
    fireEvent.change(document.querySelector('input[type="date"]') as HTMLInputElement, {
      target: { value: '2026-06-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await screen.findByText('Programa clonado com sucesso para a nova data.');
    await waitFor(() => expect(linksMontar()).toContain('/escalas?programa=novo-1'));
  });

  it('sem permissão de montar escala, clonar não oferece o atalho', async () => {
    stubFetch([{ url: '/api/programas/clonar', json: { success: true, programId: 'novo-1' } }]);
    render(
      <ProgramasClient
        {...base}
        programs={programs.map((p) => ({ ...p, canBuildSchedule: false }))}
        canBuildSchedule={false}
      />,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /Clonar programa/ })[0]);
    fireEvent.change(document.querySelector('input[type="date"]') as HTMLInputElement, {
      target: { value: '2026-06-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await screen.findByText('Programa clonado com sucesso para a nova data.');
    expect(linksMontar()).toEqual([]);
  });
});

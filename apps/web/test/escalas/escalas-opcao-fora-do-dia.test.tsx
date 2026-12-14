// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { stubBrowserApis } from '../feedback/helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/components/SchedulePrintModal', () => ({ SchedulePrintModal: () => null }));

import { EscalasClient } from '@/app/escalas/EscalasClient';
import type { AvailableVolunteer, SerializedProgram } from '@/app/escalas/EscalasClient';

beforeEach(() => stubBrowserApis());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 2099-01-10 é sábado (weekday 6) em São Paulo
const INICIO = '2099-01-10T13:00:00.000Z';
const FIM = '2099-01-10T14:00:00.000Z';

const programs: SerializedProgram[] = [
  {
    id: 'p1',
    title: 'Culto de Sábado',
    date: INICIO,
    slots: [
      {
        id: 's1',
        title: 'Abertura',
        departmentId: 'd1',
        departmentName: 'Louvor',
        functionId: null,
        functionName: null,
        startsAt: INICIO,
        endsAt: FIM,
        requiredCount: 1,
        assignments: [],
      },
    ],
  },
];

const vol = (id: string, name: string, weekdays: number[]): AvailableVolunteer => ({
  id,
  name,
  departmentIds: ['d1'],
  functionIds: [],
  availabilities: weekdays.map((weekday) => ({ kind: 'PREFERRED_WEEKDAY' as const, weekday })),
});

describe('escalas: voluntário fora do dia preferido', () => {
  it('a opção fica desabilitada, pois o servidor recusa a atribuição; sem preferência segue liberado', () => {
    render(
      <EscalasClient
        programs={programs}
        volunteers={[vol('u1', 'Domingueira', [0]), vol('u2', 'Sabadista', [6]), vol('u3', 'Sem preferência', [])]}
        isManagerOrAdmin
        canManageAll
        initialProgramId="p1"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Escalar voluntário/ }));
    const select = screen.getByText('Selecione um voluntário...').closest('select')!;

    const fora = within(select).getByRole('option', { name: /Domingueira/ }) as HTMLOptionElement;
    expect(fora.disabled).toBe(true);
    expect(fora.textContent).toMatch(/Fora dos dias preferidos/);

    expect((within(select).getByRole('option', { name: /Sabadista/ }) as HTMLOptionElement).disabled).toBe(false);
    expect((within(select).getByRole('option', { name: /Sem preferência/ }) as HTMLOptionElement).disabled).toBe(false);
  });
});

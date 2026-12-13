// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/PushNotificationManager', () => ({ PushNotificationManager: () => null }));

import { IgrejasClient, type ChurchListItem } from '@/app/igrejas/IgrejasClient';
import { DepartamentosClient } from '@/app/departamentos/DepartamentosClient';
import { ProgramasClient } from '@/app/programas/ProgramasClient';
import { MembrosClient, type MemberListItem } from '@/app/membros/MembrosClient';
import { PerfilClient } from '@/app/perfil/PerfilClient';

beforeEach(() => stubBrowserApis());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const alertsOutside = (container: HTMLElement) =>
  screen.queryAllByRole('alert').filter((a) => !container.contains(a));

describe('igrejas', () => {
  const church = (id: string, name: string): ChurchListItem => ({
    id,
    name,
    slug: name.toLowerCase(),
    phone: null,
    logoUrl: null,
    primaryColor: '#0F4C5C',
    secondaryColor: '#B45309',
    active: true,
    address: null,
    pastors: [],
    counts: { members: 0, departments: 0, programs: 0 },
  });
  const props = {
    initialChurches: [church('c1', 'Sede'), church('c2', 'Filial')],
    availablePastors: [],
    activeChurchId: 'c1',
    userRole: 'ADMIN_MASTER',
    userId: 'u1',
  };

  it('erro de criar fica dentro do modal (não atrás dele) e some ao fechar e reabrir', async () => {
    stubFetch([{ url: '/api/igrejas', method: 'POST', json: { success: false, error: 'Slug já existe.' }, status: 409 }]);
    render(<IgrejasClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Nova Congregação/ }));
    const panel = document.querySelector('.menu-panel') as HTMLElement;
    fireEvent.submit(panel.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(panel.contains(alert)).toBe(true);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: /Nova Congregação/ }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro ao alternar congregação fica no cartão daquela congregação e com Tentar de novo', async () => {
    stubFetch([{ url: '/api/igrejas/alternar', json: { success: false, error: 'Sem acesso.' }, status: 403 }]);
    render(<IgrejasClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Alternar para esta/ }));
    const alert = await screen.findByRole('alert');
    const card = alert.closest('.card') as HTMLElement;
    expect(card.textContent).toContain('Filial');
    expect(card.textContent).not.toContain('Sede');
    expect(within(card).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('departamentos', () => {
  const dept = (id: string, name: string) => ({ id, name, functions: [], membersCount: 0, members: [] });
  const props = {
    departments: [dept('d1', 'Louvor'), dept('d2', 'Mídia')],
    activeUsers: [],
    isAdmin: true,
    managedDepartmentIds: [],
  };

  it('erro de criar departamento fica no modal e não na página', async () => {
    stubFetch([{ url: '/api/departamentos', method: 'POST', json: { success: false, error: 'Nome em uso.' }, status: 409 }]);
    render(<DepartamentosClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Novo Departamento' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(dialog.contains(alert)).toBe(true);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Novo Departamento' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro ao criar função aparece só no cartão do departamento em que foi tentado', async () => {
    stubFetch([{ url: '/api/departamentos/funcoes', json: { success: false, error: 'Função duplicada.' }, status: 409 }]);
    render(<DepartamentosClient {...props} />);
    fireEvent.click(screen.getAllByRole('button', { name: '+ Nova Função' })[1]);
    fireEvent.change(screen.getByLabelText('Nome da nova função'), { target: { value: 'Teclado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    const alert = await screen.findByRole('alert');
    const card = alert.closest('.card') as HTMLElement;
    expect(card.textContent).toContain('Mídia');
    expect(card.textContent).not.toContain('Louvor');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('programas', () => {
  const props = {
    programs: [
      { id: 'p1', title: 'Culto A', date: '2026-05-10T12:00:00.000Z', departments: [], slotsCount: 1 },
      { id: 'p2', title: 'Culto B', date: '2026-05-17T12:00:00.000Z', departments: [], slotsCount: 1 },
    ],
    departments: [{ id: 'd1', name: 'Louvor', functions: [] }],
    canManage: true,
  };

  it('erro de validação do modal fica no modal e some ao trocar para a aba recorrente', async () => {
    stubFetch([]);
    render(<ProgramasClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Novo Compromisso/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(dialog.contains(alert)).toBe(true);
    expect(alert.textContent).toContain('Selecione pelo menos um departamento');
    fireEvent.click(within(dialog).getByRole('button', { name: /Recorrência/ }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('data de clonagem ausente gera erro de campo só na linha do programa clonado', async () => {
    stubFetch([]);
    render(<ProgramasClient {...props} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Clonar programa/ })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    const msg = await screen.findByText('Informe a data de destino para clonar o programa.');
    expect((msg.closest('div[class*="p-4"]') as HTMLElement).textContent).toContain('Culto B');
    expect((msg.closest('div[class*="p-4"]') as HTMLElement).textContent).not.toContain('Culto A');
    const date = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(date.getAttribute('aria-describedby')).toBe(msg.id);
    fireEvent.change(date, { target: { value: '2026-06-01' } });
    expect(screen.queryByText('Informe a data de destino para clonar o programa.')).toBeNull();
  });
});

describe('membros', () => {
  const member = (id: string, name: string): MemberListItem => ({
    id,
    name,
    email: `${id}@x.com`,
    globalRole: 'USER',
    phonePrimary: null,
    whatsapp: null,
    photoUrl: null,
    status: 'ACTIVE',
    isMinor: false,
    guardianName: null,
    guardianPhone: null,
    memberships: [],
  });
  const props = {
    initialMembers: [member('m1', 'Ana'), member('m2', 'Bruno')],
    departments: [],
    isAdmin: true,
    canAssignElder: true,
    currentChurchId: null,
    managedDepartmentIds: [],
  };

  it('recusa ao tornar ancião aparece só na linha do membro tentado', async () => {
    stubFetch([]);
    render(<MembrosClient {...props} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Tornar Ancião/ })[1]);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Selecione uma congregação ativa primeiro.');
    const row = alert.closest('div[class*="min-h-[56px]"]') as HTMLElement;
    expect(row.textContent).toContain('Bruno');
    expect(row.textContent).not.toContain('Ana');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('erro do modal de edição fica no modal e some ao fechar/reabrir e ao trocar de aba', async () => {
    stubFetch([{ url: '/api/membros', method: 'PUT', json: { success: false, error: 'E-mail em uso.' }, status: 409 }]);
    render(<MembrosClient {...props} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Editar/ })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(dialog.contains(alert)).toBe(true);
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: /Cargos e Departamentos/ }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: /Dados Pessoais/ }));
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    await screen.findByRole('alert');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Editar/ })[0]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('perfil', () => {
  const data = {
    id: 'u1',
    name: 'Ana',
    email: 'ana@x.com',
    address: {},
    emergencyContact: {},
    preferredChannel: 'EMAIL' as const,
    globalRole: 'USER',
    status: 'ACTIVE',
    optOutWhatsapp: false,
    optOutEmail: false,
    optOutPush: false,
    optOutSms: false,
    mfaEnabled: false,
    memberships: [],
  };

  it('erro de salvar fica no topo e some ao trocar de aba; erro do 2FA fica no cartão de segurança', async () => {
    stubFetch([
      { url: '/api/perfil', method: 'PUT', json: { success: false, error: 'Telefone inválido.' }, status: 400 },
      { url: '/api/auth/mfa/setup', json: { success: false, error: '2FA indisponível.' }, status: 500 },
    ]);
    const { container } = render(<PerfilClient initialData={data} />);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    expect((await screen.findByRole('alert')).textContent).toContain('Telefone inválido.');

    fireEvent.click(screen.getByRole('button', { name: /Segurança/ }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Configurar autenticação em duas etapas' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('2FA indisponível.');
    expect(screen.queryByText('Telefone inválido.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Privacidade/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('erro de exportar fica junto ao botão de exportar e não no topo', async () => {
    stubFetch([{ url: '/api/perfil/exportar', json: {}, status: 500 }]);
    render(<PerfilClient initialData={data} />);
    fireEvent.click(screen.getByRole('button', { name: /Privacidade/ }));
    fireEvent.click(screen.getByRole('button', { name: /Baixar cópia dos meus dados/ }));
    const alert = await screen.findByRole('alert');
    const exportButton = screen.getByRole('button', { name: /Baixar cópia dos meus dados/ });
    expect(alert.parentElement?.parentElement).toBe(exportButton.parentElement);
    expect(alertsOutside(exportButton.parentElement as HTMLElement)).toHaveLength(0);
  });
});

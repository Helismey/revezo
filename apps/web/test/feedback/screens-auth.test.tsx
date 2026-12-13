// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

const TOKEN = 'a'.repeat(40);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(`token=${'a'.repeat(40)}`),
}));

import LoginPage from '@/app/login/page';
import EsqueciSenhaPage from '@/app/esqueci-senha/page';
import RegisterPage from '@/app/cadastro/page';
import { RedefinirSenhaClient } from '@/app/redefinir-senha/RedefinirSenhaClient';
import ConfirmarClient from '@/app/confirmar/[token]/ConfirmarClient';

beforeEach(() => stubBrowserApis());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('login', () => {
  it('erro de credenciais aparece no cartão e some ao corrigir o e-mail', async () => {
    stubFetch([{ url: '/api/auth/login', json: { success: false, error: 'Credenciais inválidas.' }, status: 401 }]);
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'a@b.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo-longo-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Credenciais inválidas.');
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'c@d.com' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('esqueci-senha', () => {
  it('erro de solicitação some ao editar o e-mail; sucesso não é confundido com erro', async () => {
    stubFetch([
      { url: '/api/auth/forgot-password', json: (_b: unknown, c: number) => (c === 1 ? { error: 'Muitas tentativas.' } : { message: 'Enviado.' }), status: 429 },
    ]);
    render(<EsqueciSenhaPage />);
    fireEvent.change(screen.getByLabelText('E-mail cadastrado'), { target: { value: 'a@b.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Muitas tentativas.');
    fireEvent.change(screen.getByLabelText('E-mail cadastrado'), { target: { value: 'x@y.com' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('cadastro', () => {
  it('termos não aceitos geram erro no campo (aria-describedby) e não no topo; marcar o campo limpa', async () => {
    stubFetch([{ url: '/api/public/igrejas', json: { success: true, churches: [] } }]);
    const { container } = render(<RegisterPage />);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    const msg = await screen.findByText('Você deve concordar com os termos de privacidade para prosseguir.');
    const checkbox = container.querySelector('input[name="termsAccepted"]') as HTMLInputElement;
    expect(checkbox.getAttribute('aria-describedby')).toBe(msg.id);
    expect(checkbox.getAttribute('aria-invalid')).toBe('true');
    expect(msg.closest('form')).not.toBeNull();
    fireEvent.click(checkbox);
    expect(screen.queryByText('Você deve concordar com os termos de privacidade para prosseguir.')).toBeNull();
  });

  it('erro do servidor aparece no topo e não no campo de termos', async () => {
    stubFetch([
      { url: '/api/public/igrejas', json: { success: true, churches: [] } },
      { url: '/api/public/cadastro', json: { success: false, error: 'E-mail já cadastrado.' }, status: 409 },
      { url: '/api/', json: { success: false, error: 'E-mail já cadastrado.' }, status: 409 },
    ]);
    const { container } = render(<RegisterPage />);
    fireEvent.click(container.querySelector('input[name="termsAccepted"]') as HTMLInputElement);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('E-mail já cadastrado.');
    expect(alert.closest('form')).toBeNull();
    expect(container.querySelector('input[name="termsAccepted"]')!.getAttribute('aria-invalid')).toBeNull();
  });
});

describe('redefinir-senha', () => {
  async function renderReady() {
    stubFetch([
      { url: `/api/auth/reset-password?token=${TOKEN}`, method: 'GET', json: { valid: true, userName: 'Ana' } },
      { url: '/api/auth/reset-password', method: 'POST', json: { success: false, error: 'Token expirado.' }, status: 400 },
    ]);
    render(<RedefinirSenhaClient />);
    await screen.findByLabelText(/^Nova Senha/);
  }

  it('senha curta gera erro junto ao campo de senha, não no da confirmação, e some ao digitar', async () => {
    await renderReady();
    const senha = screen.getByLabelText(/^Nova Senha/) as HTMLInputElement;
    const confirmar = screen.getByLabelText('Confirmar Nova Senha') as HTMLInputElement;
    fireEvent.change(senha, { target: { value: 'curta' } });
    fireEvent.change(confirmar, { target: { value: 'curta' } });
    fireEvent.submit(senha.closest('form') as HTMLFormElement);
    const msg = screen.getByText('A nova senha deve ter no mínimo 12 caracteres.');
    expect(senha.getAttribute('aria-describedby')).toBe(msg.id);
    expect(confirmar.getAttribute('aria-describedby')).toBeNull();
    fireEvent.change(senha, { target: { value: 'uma-senha-bem-longa' } });
    expect(screen.queryByText('A nova senha deve ter no mínimo 12 caracteres.')).toBeNull();
  });

  it('confirmação divergente aparece junto à confirmação e erro do servidor vai ao topo', async () => {
    await renderReady();
    const senha = screen.getByLabelText(/^Nova Senha/) as HTMLInputElement;
    const confirmar = screen.getByLabelText('Confirmar Nova Senha') as HTMLInputElement;
    fireEvent.change(senha, { target: { value: 'uma-senha-bem-longa' } });
    fireEvent.change(confirmar, { target: { value: 'outra-senha-diferente' } });
    fireEvent.submit(senha.closest('form') as HTMLFormElement);
    const msg = screen.getByText('A confirmação de senha não confere com a nova senha digitada.');
    expect(confirmar.getAttribute('aria-describedby')).toBe(msg.id);
    expect(senha.getAttribute('aria-describedby')).toBeNull();

    fireEvent.change(confirmar, { target: { value: 'uma-senha-bem-longa' } });
    fireEvent.submit(senha.closest('form') as HTMLFormElement);
    const alert = await screen.findByText('Token expirado.');
    expect(alert.closest('form')).toBeNull();
  });
});

describe('confirmar/[token]', () => {
  const data = {
    token: 'tok',
    assignmentId: 'as1',
    status: 'PENDING' as const,
    declinedReason: null,
    memberFirstName: 'Maria',
    memberFullName: 'Maria Silva',
    programTitle: 'Culto',
    departmentName: 'Louvor',
    functionName: 'Teclado',
    startsAt: '2026-05-10T12:00:00.000Z',
    endsAt: '2026-05-10T14:00:00.000Z',
    expiresAt: '2026-05-11T12:00:00.000Z',
  };
  const church = { name: 'Igreja', logoUrl: null, primaryColor: '#0F4C5C' };

  it('erro de confirmar fica junto dos botões; erro de desmarcar fica no formulário e some ao voltar', async () => {
    stubFetch([
      { url: '/api/confirmar/tok', json: (b: unknown) => ({ success: false, error: (b as { action: string }).action === 'CONFIRM' ? 'Falha ao confirmar.' : 'Falha ao desmarcar.' }), status: 500 },
    ]);
    render(<ConfirmarClient initialData={data} church={church} />);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar presença/ }));
    const confirmError = await screen.findByRole('alert');
    expect(confirmError.textContent).toContain('Falha ao confirmar.');

    fireEvent.click(screen.getByRole('button', { name: /Não poderei ir/ }));
    expect(screen.queryByRole('alert')).toBeNull();

    const form = screen.getByRole('button', { name: 'Confirmar desmarcação' }).closest('form') as HTMLFormElement;
    fireEvent.submit(form);
    const declineError = await screen.findByRole('alert');
    expect(declineError.textContent).toContain('Falha ao desmarcar.');
    expect(within(form).getByRole('alert')).toBe(declineError);
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

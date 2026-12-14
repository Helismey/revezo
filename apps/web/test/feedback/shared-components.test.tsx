// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { stubBrowserApis, stubFetch } from './helpers';

// O caminho atual é controlado pelo teste (o ChurchSelector limpa o erro quando ele muda).
const nav = vi.hoisted(() => ({ pathname: '/escalas', refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/capacitor-adapter', () => ({ isCapacitorNative: () => false }));
vi.mock('@/lib/capacitor-push', () => ({ registerNativePush: vi.fn() }));

import { ChurchSelector } from '@/components/ChurchSelector';
import { CalendarSubscriptionButton } from '@/components/CalendarSubscriptionButton';
import { PushNotificationManager } from '@/components/PushNotificationManager';
import { ConfirmDialog, Modal } from '@/components/Modal';

beforeEach(() => {
  nav.pathname = '/escalas';
  nav.refresh.mockClear();
  stubBrowserApis();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ChurchSelector', () => {
  const churches = [
    { id: 'c1', name: 'Sede', slug: 'sede' },
    { id: 'c2', name: 'Filial', slug: 'filial' },
  ];
  const props = { currentChurch: churches[0], availableChurches: churches, canSwitch: true };
  const escolher = (id: string) =>
    fireEvent.change(screen.getByLabelText('Selecionar congregação ativa'), { target: { value: id } });

  it('403 vira texto em pt-BR, no próprio seletor, e a tela não é recarregada', async () => {
    stubFetch([{ url: '/api/igrejas/alternar', json: { success: false, error: 'Forbidden' }, status: 403 }]);
    render(<ChurchSelector {...props} />);
    escolher('c2');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Você não tem acesso a essa congregação.');
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it('o erro some ao navegar para outra página (a barra de navegação não desmonta)', async () => {
    stubFetch([{ url: '/api/igrejas/alternar', json: { success: false }, status: 500 }]);
    const { rerender } = render(<ChurchSelector {...props} />);
    escolher('c2');
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível alternar de congregação.');
    nav.pathname = '/membros';
    rerender(<ChurchSelector {...props} />);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('o erro some na tentativa seguinte, que dá certo', async () => {
    let call = 0;
    stubFetch([
      { url: '/api/igrejas/alternar', json: () => ({ success: ++call > 1 }), status: 200, },
    ]);
    // 1ª tentativa: HTTP 500; 2ª: sucesso
    const fetchMock = vi.fn(async () => (++call === 1 ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ success: true }) }));
    call = 0;
    vi.stubGlobal('fetch', fetchMock);
    render(<ChurchSelector {...props} />);
    escolher('c2');
    await screen.findByRole('alert');
    escolher('c2');
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem conexão, mostra mensagem de conexão (sem "Failed to fetch")', async () => {
    stubFetch([{ url: '/api/igrejas/alternar', json: {}, networkError: true }]);
    render(<ChurchSelector {...props} />);
    escolher('c2');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Erro de conexão');
    expect(alert.textContent).not.toMatch(/fetch/i);
  });
});

describe('CalendarSubscriptionButton', () => {
  const links = { success: true, icsUrl: 'https://x/escala.ics', webcalUrl: 'webcal://x/escala.ics' };

  it('erro ao gerar o link fica dentro do diálogo, com "Tentar de novo", e não volta ao reabrir', async () => {
    let call = 0;
    stubFetch([
      {
        url: '/api/calendario/token',
        json: () => (++call === 1 ? { success: false, error: 'TypeError: x is undefined' } : links),
        status: 200,
      },
    ]);
    render(<CalendarSubscriptionButton />);
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const dialog = await screen.findByRole('dialog');
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível gerar o link de calendário.');
    expect(alert.textContent).not.toContain('TypeError');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Reabrir: o erro antigo não reaparece e a nova tentativa funciona.
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const reaberto = await screen.findByRole('dialog');
    await within(reaberto).findByLabelText('Link de assinatura do calendário');
    expect(within(reaberto).queryByRole('alert')).toBeNull();
  });

  it('"Tentar de novo" repete a geração do link', async () => {
    let call = 0;
    stubFetch([
      { url: '/api/calendario/token', json: () => (++call === 1 ? { success: false, error: 'Sem permissão.' } : links), status: 200 },
    ]);
    render(<CalendarSubscriptionButton />);
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Tentar de novo' }));
    await within(dialog).findByLabelText('Link de assinatura do calendário');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('falha ao copiar avisa a pessoa (antes era engolida) e some ao fechar', async () => {
    stubFetch([{ url: '/api/calendario/token', json: links }]);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => Promise.reject(new Error('NotAllowedError'))) },
    });
    render(<CalendarSubscriptionButton />);
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText('Link de assinatura do calendário');
    fireEvent.click(within(dialog).getByRole('button', { name: /Copiar/ }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível copiar automaticamente');
    expect(within(dialog).queryByText('Copiado')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const reaberto = await screen.findByRole('dialog');
    expect(within(reaberto).queryByRole('alert')).toBeNull();
  });

  it('copiar com sucesso mostra "Copiado"', async () => {
    stubFetch([{ url: '/api/calendario/token', json: links }]);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<CalendarSubscriptionButton />);
    fireEvent.click(screen.getByRole('button', { name: /Sincronizar com Calendário/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText('Link de assinatura do calendário');
    fireEvent.click(within(dialog).getByRole('button', { name: /Copiar/ }));
    await within(dialog).findByText('Copiado');
    expect(writeText).toHaveBeenCalledWith('webcal://x/escala.ics');
  });
});

describe('PushNotificationManager', () => {
  function stubPush(opts: { subscribe: () => Promise<unknown>; publicKeyStatus?: number; publicKeyBody?: unknown }) {
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => null), subscribe: vi.fn(opts.subscribe) },
    };
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default', requestPermission: vi.fn(async () => 'granted') }));
    vi.stubGlobal('PushManager', class {});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: vi.fn(async () => registration), register: vi.fn(async () => registration) },
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    });
    return stubFetch([
      {
        url: '/api/push/public-key',
        json: opts.publicKeyBody ?? { success: true, publicKey: 'AQAB' },
        status: opts.publicKeyStatus ?? 200,
      },
      { url: '/api/push/subscribe', json: { success: true } },
    ]);
  }

  it('exceção do navegador não vai para a tela e o aviso tem role="alert" (leitor de tela)', async () => {
    stubPush({ subscribe: async () => Promise.reject(new Error('Registration failed - push service error')) });
    render(<PushNotificationManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar notificações/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível ativar as notificações neste aparelho.');
    expect(alert.textContent).not.toContain('Registration failed');
    expect(alert.getAttribute('aria-live')).toBe('assertive');
  });

  it('erro técnico do servidor vira texto em pt-BR e 403 usa a mensagem de permissão', async () => {
    stubPush({
      subscribe: async () => ({ toJSON: () => ({}) }),
      publicKeyStatus: 403,
      publicKeyBody: { success: false, error: 'Unexpected token < in JSON' },
    });
    render(<PushNotificationManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar notificações/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Você não tem permissão para fazer isso.');
  });

  it('sucesso usa role="status" e substitui o erro anterior (um único aviso por vez)', async () => {
    let tentativa = 0;
    stubPush({
      subscribe: async () => {
        if (++tentativa === 1) throw new Error('boom');
        return { toJSON: () => ({ endpoint: 'https://push/x' }) };
      },
    });
    render(<PushNotificationManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar notificações/ }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: /Ativar notificações/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Notificações ativadas com sucesso');
    expect(status.getAttribute('aria-live')).toBe('polite');
  });
});

describe('ConfirmDialog e Modal (escopo de diálogo)', () => {
  const base = { title: 'Remover', description: 'Remover este item?', onConfirm: vi.fn() };

  it('Escape fecha o diálogo e o foco volta ao botão que o abriu', () => {
    const onClose = vi.fn();
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <ConfirmDialog {...base} isOpen={open} onClose={() => { onClose(); setOpen(false); }} />
        </>
      );
    }
    render(<Harness />);
    const abrir = screen.getByRole('button', { name: 'Abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(abrir);
  });

  it('com a ação em andamento, Escape não fecha (como o botão Cancelar desabilitado)', () => {
    const onClose = vi.fn();
    render(<ConfirmDialog {...base} isOpen onClose={onClose} loading />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('com dois diálogos empilhados, Escape fecha só o de cima', () => {
    const fechaBase = vi.fn();
    const fechaTopo = vi.fn();
    render(
      <>
        <Modal isOpen onClose={fechaBase} title="Base">
          <p>conteúdo</p>
        </Modal>
        <ConfirmDialog {...base} isOpen onClose={fechaTopo} />
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(fechaTopo).toHaveBeenCalledTimes(1);
    expect(fechaBase).not.toHaveBeenCalled();
  });

  it('o campo de motivo não vaza entre aberturas', () => {
    function Harness() {
      const [open, setOpen] = React.useState(true);
      return (
        <>
          <button onClick={() => setOpen(true)}>Reabrir</button>
          <ConfirmDialog {...base} isOpen={open} withInput onClose={() => setOpen(false)} />
        </>
      );
    }
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Motivo (opcional)'), { target: { value: 'viagem' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    act(() => screen.getByRole('button', { name: 'Reabrir' }).click());
    expect((screen.getByLabelText('Motivo (opcional)') as HTMLInputElement).value).toBe('');
  });

  it('Tab fica dentro do diálogo (último volta ao primeiro)', () => {
    render(<ConfirmDialog {...base} isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    const botoes = within(dialog).getAllByRole('button');
    botoes[botoes.length - 1].focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(botoes[0]);
  });
});

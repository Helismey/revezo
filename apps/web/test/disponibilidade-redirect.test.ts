import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * /disponibilidade virou a aba "Disponibilidade" de /minha-escala. A rota antiga é só um redirect de
 * servidor (links de notificações já enviadas e favoritos) e deve preservar a query. O guard de
 * sessão fica no destino, então a página antiga não consulta banco nem sessão.
 */
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock('@revezo/db', () => ({ prisma: {} }));
vi.mock('../src/lib/auth-service', () => ({ getSession: vi.fn(), getCurrentUserContext: vi.fn() }));

import * as authService from '../src/lib/auth-service';
import DisponibilidadePage from '../src/app/disponibilidade/page';

describe('/disponibilidade: redirect para /minha-escala?aba=disponibilidade', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem query vai para a aba Disponibilidade', async () => {
    await expect(DisponibilidadePage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'REDIRECT:/minha-escala?aba=disponibilidade',
    );
  });

  it('preserva a query recebida (ex.: origem de notificação)', async () => {
    await expect(
      DisponibilidadePage({ searchParams: Promise.resolve({ origem: 'email', mes: '2026-12' }) }),
    ).rejects.toThrow('REDIRECT:/minha-escala?aba=disponibilidade&origem=email&mes=2026-12');
  });

  it('a aba da rota antiga vence um ?aba= enviado na URL', async () => {
    await expect(DisponibilidadePage({ searchParams: Promise.resolve({ aba: 'trocas' }) })).rejects.toThrow(
      'REDIRECT:/minha-escala?aba=disponibilidade',
    );
  });

  it('o destino é sempre local (não é um redirect aberto)', async () => {
    const alvo = await DisponibilidadePage({
      searchParams: Promise.resolve({ next: 'https://evil.example', url: '//evil.example' }),
    }).catch((e: Error) => e.message);
    expect(String(alvo)).toMatch(/^REDIRECT:\/minha-escala\?/);
    expect(String(alvo).startsWith('REDIRECT://')).toBe(false);
  });

  it('não depende de sessão nem de banco (o guard vive em /minha-escala)', async () => {
    await expect(DisponibilidadePage({ searchParams: Promise.resolve({}) })).rejects.toThrow('REDIRECT:');
    expect(authService.getSession).not.toHaveBeenCalled();
    expect(authService.getCurrentUserContext).not.toHaveBeenCalled();
  });
});

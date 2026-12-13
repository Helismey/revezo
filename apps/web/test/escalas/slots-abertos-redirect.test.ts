import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * U1: /slots-abertos virou a aba "Vagas abertas" de /escalas. A rota antiga é só um redirect de
 * servidor (links já enviados em notificações continuam valendo) e não consulta nada do banco.
 */
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock('@revezo/db', () => ({
  getOpenSlotsWithSuggestions: vi.fn(),
  prisma: {},
}));

import { getOpenSlotsWithSuggestions } from '@revezo/db';
import SlotsAbertosPage from '../../src/app/slots-abertos/page';

describe('/slots-abertos: redirect para /escalas?aba=vagas', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem query vai para /escalas?aba=vagas', async () => {
    await expect(SlotsAbertosPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'REDIRECT:/escalas?aba=vagas',
    );
  });

  it('preserva a query string recebida', async () => {
    await expect(
      SlotsAbertosPage({ searchParams: Promise.resolve({ programa: 'p1', origem: 'email' }) }),
    ).rejects.toThrow('REDIRECT:/escalas?aba=vagas&programa=p1&origem=email');
  });

  it('não deixa um aba= antigo mudar o destino', async () => {
    await expect(SlotsAbertosPage({ searchParams: Promise.resolve({ aba: 'montagem' }) })).rejects.toThrow(
      'REDIRECT:/escalas?aba=vagas',
    );
  });

  it('funciona sem searchParams e não carrega dados (o guard e os dados ficam em /escalas)', async () => {
    await expect(SlotsAbertosPage({})).rejects.toThrow('REDIRECT:/escalas?aba=vagas');
    expect(getOpenSlotsWithSuggestions).not.toHaveBeenCalled();
  });
});

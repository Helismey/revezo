import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '../src/proxy';

const fromDe = (url: string) => {
  const res = proxy(new NextRequest(url));
  expect(res.status).toBe(307);
  const location = new URL(res.headers.get('location')!);
  expect(location.pathname).toBe('/login');
  return location.searchParams.get('from');
};

describe('proxy: redirect ao login preserva o deep link', () => {
  it('mantém caminho e query (aba, sub, escala)', () => {
    expect(fromDe('https://escala.igreja.org/minha-escala?aba=trocas&sub=recebidas')).toBe(
      '/minha-escala?aba=trocas&sub=recebidas',
    );
    expect(fromDe('https://escala.igreja.org/escalas?aba=vagas&programa=p1')).toBe('/escalas?aba=vagas&programa=p1');
  });

  it('sem query o from continua sendo só o caminho', () => {
    expect(fromDe('https://escala.igreja.org/membros')).toBe('/membros');
  });

  it('o from sempre começa com uma barra simples (login/page.tsx revalida)', () => {
    const from = fromDe('https://escala.igreja.org/escalas?next=//evil.com');
    expect(from!.startsWith('/')).toBe(true);
    expect(from!.startsWith('//')).toBe(false);
  });

  it('query gigante é descartada para não estourar a URL', () => {
    expect(fromDe(`https://escala.igreja.org/escalas?x=${'a'.repeat(600)}`)).toBe('/escalas');
  });
});

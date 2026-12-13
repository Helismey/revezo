import { describe, expect, it } from 'vitest';
import {
  MINHA_ESCALA_ABAS,
  buildMinhaEscalaUrl,
  resolveMinhaEscalaAba,
} from '../src/app/minha-escala/abas';

describe('abas de /minha-escala', () => {
  it('declara as abas existentes, com escalas primeiro (estrutura extensível para trocas)', () => {
    expect(MINHA_ESCALA_ABAS.map((a) => a.id)).toEqual(['escalas', 'disponibilidade']);
    expect(MINHA_ESCALA_ABAS.every((a) => a.label.length > 0)).toBe(true);
  });

  describe('resolveMinhaEscalaAba', () => {
    it('aba inicial é escalas (inclusive quando há escalas não confirmadas)', () => {
      expect(resolveMinhaEscalaAba(undefined)).toBe('escalas');
      expect(resolveMinhaEscalaAba('')).toBe('escalas');
    });

    it('aceita as abas conhecidas', () => {
      expect(resolveMinhaEscalaAba('escalas')).toBe('escalas');
      expect(resolveMinhaEscalaAba('disponibilidade')).toBe('disponibilidade');
    });

    it('valor desconhecido ou fora do contrato cai em escalas (aba trocas ainda não existe)', () => {
      expect(resolveMinhaEscalaAba('trocas')).toBe('escalas');
      expect(resolveMinhaEscalaAba('<script>')).toBe('escalas');
      expect(resolveMinhaEscalaAba(['disponibilidade', 'escalas'])).toBe('disponibilidade');
    });
  });

  describe('buildMinhaEscalaUrl (redirect de /disponibilidade)', () => {
    it('aponta para a aba de disponibilidade', () => {
      expect(buildMinhaEscalaUrl('disponibilidade', {})).toBe('/minha-escala?aba=disponibilidade');
    });

    it('preserva a query original', () => {
      expect(buildMinhaEscalaUrl('disponibilidade', { origem: 'perfil', x: '1' })).toBe(
        '/minha-escala?aba=disponibilidade&origem=perfil&x=1',
      );
    });

    it('a aba pedida vence uma aba que já venha na query; valores repetidos são mantidos', () => {
      expect(buildMinhaEscalaUrl('disponibilidade', { aba: 'escalas', tag: ['a', 'b'] })).toBe(
        '/minha-escala?aba=disponibilidade&tag=a&tag=b',
      );
    });

    it('codifica valores e ignora parâmetros indefinidos', () => {
      expect(buildMinhaEscalaUrl('disponibilidade', { q: 'a b&c', vazio: undefined })).toBe(
        '/minha-escala?aba=disponibilidade&q=a+b%26c',
      );
    });
  });
});

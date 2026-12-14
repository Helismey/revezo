import { describe, expect, it } from 'vitest';
import {
  MINHA_ESCALA_ABAS,
  buildMinhaEscalaUrl,
  resolveEscalaSelecionada,
  resolveMinhaEscalaAba,
  resolveTrocasSub,
} from '../src/app/minha-escala/abas';

describe('abas de /minha-escala', () => {
  it('declara as abas: escalas, trocas e disponibilidade', () => {
    expect(MINHA_ESCALA_ABAS.map((a) => a.id)).toEqual(['escalas', 'trocas', 'disponibilidade']);
    expect(MINHA_ESCALA_ABAS.every((a) => a.label.length > 0)).toBe(true);
  });

  describe('resolveMinhaEscalaAba', () => {
    it('sem pendência, a aba inicial é escalas', () => {
      expect(resolveMinhaEscalaAba(undefined)).toBe('escalas');
      expect(resolveMinhaEscalaAba('')).toBe('escalas');
      expect(resolveMinhaEscalaAba(undefined, { naoConfirmadas: 0, trocasRecebidas: 0 })).toBe('escalas');
    });

    it('sem ?aba, abre a primeira aba com pendência (escalas antes de trocas)', () => {
      expect(resolveMinhaEscalaAba(undefined, { naoConfirmadas: 2, trocasRecebidas: 1 })).toBe('escalas');
      expect(resolveMinhaEscalaAba(undefined, { naoConfirmadas: 0, trocasRecebidas: 1 })).toBe('trocas');
    });

    it('?aba explícita vence a pendência', () => {
      expect(resolveMinhaEscalaAba('escalas', { naoConfirmadas: 0, trocasRecebidas: 3 })).toBe('escalas');
      expect(resolveMinhaEscalaAba('disponibilidade', { naoConfirmadas: 0, trocasRecebidas: 3 })).toBe('disponibilidade');
      expect(resolveMinhaEscalaAba('trocas')).toBe('trocas');
    });

    it('valor desconhecido ou fora do contrato é tratado como ausente', () => {
      expect(resolveMinhaEscalaAba('<script>')).toBe('escalas');
      expect(resolveMinhaEscalaAba('aprovacoes', { naoConfirmadas: 0, trocasRecebidas: 1 })).toBe('trocas');
      expect(resolveMinhaEscalaAba(['disponibilidade', 'escalas'])).toBe('disponibilidade');
    });
  });

  describe('resolveTrocasSub', () => {
    it('padrão e valores inválidos: recebidas; solicitadas só quando pedida', () => {
      expect(resolveTrocasSub(undefined)).toBe('recebidas');
      expect(resolveTrocasSub('x')).toBe('recebidas');
      expect(resolveTrocasSub('solicitadas')).toBe('solicitadas');
      expect(resolveTrocasSub(['solicitadas', 'recebidas'])).toBe('solicitadas');
    });
  });

  describe('resolveEscalaSelecionada (?escala=ID, conveniência de interface)', () => {
    const minhas = ['a1', 'a2'];
    it('aceita só um ID que esteja entre as escalas elegíveis do usuário', () => {
      expect(resolveEscalaSelecionada('a2', minhas)).toBe('a2');
      expect(resolveEscalaSelecionada(['a1', 'zzz'], minhas)).toBe('a1');
    });
    it('ID alheio, inexistente, vazio ou ausente é ignorado', () => {
      expect(resolveEscalaSelecionada('de-outro-usuario', minhas)).toBeNull();
      expect(resolveEscalaSelecionada('', minhas)).toBeNull();
      expect(resolveEscalaSelecionada(undefined, minhas)).toBeNull();
      expect(resolveEscalaSelecionada('a1', [])).toBeNull();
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

    it('monta o link da aba Trocas com a escala escolhida', () => {
      expect(buildMinhaEscalaUrl('trocas', { escala: 'abc' })).toBe('/minha-escala?aba=trocas&escala=abc');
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

import { describe, expect, it } from 'vitest';
import { contarNaoAplicadas, montarMensagemGeracao } from '../src/lib/geracao-resultado';

describe('geracao-resultado', () => {
  it('conta as propostas que o servidor pulou', () => {
    expect(contarNaoAplicadas(5, 3)).toBe(2);
    expect(contarNaoAplicadas(3, 3)).toBe(0);
    expect(contarNaoAplicadas(2, 4)).toBe(0);
  });

  it('mensagem sem pulos não menciona "não aplicada"', () => {
    const m = montarMensagemGeracao({ createdCount: 3, requestedCount: 3, pendenteAprovacao: false });
    expect(m).toBe('3 escala(s) gerada(s) e atribuída(s) com sucesso!');
  });

  it('mensagem informa N não aplicadas e o motivo provável', () => {
    const m = montarMensagemGeracao({ createdCount: 1, requestedCount: 4, pendenteAprovacao: false });
    expect(m).toContain('1 escala(s) gerada(s)');
    expect(m).toContain('3 não aplicada(s)');
  });

  it('pastor/ancião mantém o texto de aprovação pendente e acrescenta as não aplicadas', () => {
    const m = montarMensagemGeracao({ createdCount: 2, requestedCount: 3, pendenteAprovacao: true });
    expect(m).toContain('com pendência para aprovação dos líderes de departamento');
    expect(m).toContain('1 não aplicada(s)');
  });
});

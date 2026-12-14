import { describe, expect, it } from 'vitest';
import {
  abaInicial,
  buildEscalasVagasRedirect,
  contarVagasAbertas,
  ESCALAS_ABA_MONTAGEM_URL,
  escalasDoProgramaUrl,
  parseAba,
  programaPadrao,
  temVagaUrgente,
} from '../../src/lib/escalas-url';

describe('escalas-url', () => {
  it('parseAba aceita só vagas e montagem', () => {
    expect(parseAba('vagas')).toBe('vagas');
    expect(parseAba(['montagem', 'vagas'])).toBe('montagem');
    expect(parseAba('outra')).toBeUndefined();
    expect(parseAba(undefined)).toBeUndefined();
  });

  it('redirect de /slots-abertos preserva a query e força aba=vagas', () => {
    expect(buildEscalasVagasRedirect({})).toBe('/escalas?aba=vagas');
    expect(buildEscalasVagasRedirect({ utm: 'x', programa: 'p1' })).toBe('/escalas?aba=vagas&utm=x&programa=p1');
    expect(buildEscalasVagasRedirect({ aba: 'montagem', slot: ['a', 'b'] })).toBe('/escalas?aba=vagas&slot=a&slot=b');
  });

  it('atalho Montar escala abre na aba montagem (e abaInicial respeita)', () => {
    expect(ESCALAS_ABA_MONTAGEM_URL).toBe('/escalas?aba=montagem');
    expect(parseAba('montagem')).toBe('montagem');
    expect(abaInicial({ aba: parseAba('montagem'), programaSelecionado: false, vagaUrgente: true })).toBe('montagem');
  });

  it('link do programa codifica o id', () => {
    expect(escalasDoProgramaUrl('abc')).toBe('/escalas?programa=abc');
    expect(escalasDoProgramaUrl('a&b')).toBe('/escalas?programa=a%26b');
  });

  describe('abaInicial', () => {
    it('aba explícita vence', () => {
      expect(abaInicial({ aba: 'montagem', programaSelecionado: false, vagaUrgente: true })).toBe('montagem');
      expect(abaInicial({ aba: 'vagas', programaSelecionado: true, vagaUrgente: false })).toBe('vagas');
    });
    it('sem seleção e com vaga urgente: Vagas', () => {
      expect(abaInicial({ programaSelecionado: false, vagaUrgente: true })).toBe('vagas');
    });
    it('sem seleção e sem vaga urgente: Montagem', () => {
      expect(abaInicial({ programaSelecionado: false, vagaUrgente: false })).toBe('montagem');
    });
    it('com programa selecionado: Montagem mesmo com vaga urgente', () => {
      expect(abaInicial({ programaSelecionado: true, vagaUrgente: true })).toBe('montagem');
    });
  });

  describe('temVagaUrgente', () => {
    const agora = new Date('2026-12-13T12:00:00Z');
    const parte = (startsAt: string, required: number, statuses: string[], desmarcadas?: number) => ({
      slots: [{ startsAt, requiredCount: required, assignments: statuses.map((status) => ({ status })), desmarcadas }],
    });
    it('vaga aberta nos próximos 7 dias é urgente', () => {
      expect(temVagaUrgente([parte('2026-12-20T11:00:00Z', 1, [])], agora)).toBe(true);
    });
    it('vaga aberta além de 7 dias, sem desmarcação, não é urgente', () => {
      expect(temVagaUrgente([parte('2026-12-20T13:00:00Z', 1, [])], agora)).toBe(false);
    });
    it('vaga distante com desmarcação é urgente', () => {
      expect(temVagaUrgente([parte('2027-01-20T13:00:00Z', 1, [], 1)], agora)).toBe(true);
    });
    it('parte completa próxima ou parte passada não é urgente', () => {
      expect(temVagaUrgente([parte('2026-12-15T12:00:00Z', 1, ['CONFIRMED'])], agora)).toBe(false);
      expect(temVagaUrgente([parte('2026-12-10T12:00:00Z', 1, [], 1)], agora)).toBe(false);
    });
    it('escala recusada não conta como ocupada', () => {
      expect(temVagaUrgente([parte('2026-12-15T12:00:00Z', 1, ['DECLINED'])], agora)).toBe(true);
    });
  });

  describe('contarVagasAbertas', () => {
    const agora = new Date('2026-12-13T12:00:00Z');
    const mk = (startsAt: string, required: number, statuses: string[]) => ({
      slots: [{ startsAt, requiredCount: required, assignments: statuses.map((status) => ({ status })) }],
    });
    it('conta só partes futuras incompletas', () => {
      const programs = [
        mk('2026-12-01T12:00:00Z', 2, []), // passado
        mk('2026-12-20T12:00:00Z', 2, ['CONFIRMED']), // aberta
        mk('2026-12-21T12:00:00Z', 1, ['PENDING']), // completa
        mk('2026-12-22T12:00:00Z', 1, ['DECLINED']), // aberta (recusada não conta)
      ];
      expect(contarVagasAbertas(programs, agora)).toBe(2);
    });
  });

  describe('programaPadrao', () => {
    const programs = [
      { id: 'velho', date: '2026-11-01T22:00:00Z' },
      { id: 'hoje', date: '2026-12-13T22:00:00Z' },
      { id: 'proximo', date: '2026-12-20T22:00:00Z' },
    ];
    const agora = new Date('2026-12-13T15:00:00Z'); // 12:00 em São Paulo

    it('o padrão é o próximo programa a partir de hoje, não o mais antigo', () => {
      expect(programaPadrao(programs, undefined, agora)).toBe('hoje');
      expect(programaPadrao(programs, undefined, new Date('2026-12-14T15:00:00Z'))).toBe('proximo');
    });
    it('programa pedido válido é usado; id inválido ou fora do escopo é ignorado', () => {
      expect(programaPadrao(programs, 'proximo', agora)).toBe('proximo');
      expect(programaPadrao(programs, 'de-outra-igreja', agora)).toBe('hoje');
    });
    it('sem programa futuro cai no mais recente; sem programas devolve vazio', () => {
      expect(programaPadrao(programs, undefined, new Date('2027-01-10T15:00:00Z'))).toBe('proximo');
      expect(programaPadrao([], 'x', agora)).toBe('');
    });
    it('um programa de hoje à noite (UTC já no dia seguinte) ainda conta como hoje', () => {
      const lista = [
        { id: 'ontem', date: '2026-12-12T22:00:00Z' },
        { id: 'culto', date: '2026-12-14T01:00:00Z' }, // 22:00 do dia 13 em SP
      ];
      const tardeDe13 = new Date('2026-12-14T00:30:00Z'); // 21:30 do dia 13 em SP
      expect(programaPadrao(lista, undefined, tardeDe13)).toBe('culto');
    });
  });
});

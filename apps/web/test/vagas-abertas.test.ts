import { describe, expect, it } from 'vitest';
import {
  contarEscalasAtivas,
  contarPartesComVagaAberta,
  parteTemVagaAberta,
  temVagaAberta,
  vagasFaltantes,
} from '../src/lib/vagas-abertas';
import { contarVagasAbertas, temVagaUrgente } from '../src/lib/escalas-url';

const agora = new Date('2026-12-13T12:00:00Z');
const st = (...s: string[]) => s.map((status) => ({ status }));

describe('vagas-abertas: critério único', () => {
  it('só PENDING e CONFIRMED contam como escala ativa', () => {
    expect(contarEscalasAtivas(st('PENDING', 'CONFIRMED', 'PENDING_APPROVAL', 'DECLINED', 'SUBSTITUTED'))).toBe(2);
  });

  it('PENDING_APPROVAL não preenche a vaga', () => {
    expect(parteTemVagaAberta({ requiredCount: 1, assignments: st('PENDING_APPROVAL') })).toBe(true);
  });

  it('parte completa sem desmarcação está fechada', () => {
    expect(parteTemVagaAberta({ requiredCount: 2, assignments: st('PENDING', 'CONFIRMED') })).toBe(false);
  });

  it('parte completa com desmarcação continua aberta (mesmo critério da lista de vagas)', () => {
    expect(parteTemVagaAberta({ requiredCount: 1, assignments: st('CONFIRMED', 'DECLINED') })).toBe(true);
    expect(temVagaAberta({ requiredCount: 1, ativas: 1, desmarcadas: 1 })).toBe(true);
    expect(temVagaAberta({ requiredCount: 1, ativas: 1 })).toBe(false);
  });

  it('desmarcadas informadas à parte (assignments já sem DECLINED) valem igual', () => {
    expect(parteTemVagaAberta({ requiredCount: 1, assignments: st('CONFIRMED'), desmarcadas: 1 })).toBe(true);
  });

  it('vagasFaltantes nunca é negativo', () => {
    expect(vagasFaltantes(2, 1)).toBe(1);
    expect(vagasFaltantes(1, 3)).toBe(0);
  });

  it('contarPartesComVagaAberta ignora partes passadas', () => {
    const partes = [
      { startsAt: '2026-12-12T12:00:00Z', requiredCount: 1, assignments: [] },
      { startsAt: '2026-12-14T12:00:00Z', requiredCount: 1, assignments: [] },
      { startsAt: '2026-12-15T12:00:00Z', requiredCount: 1, assignments: st('CONFIRMED') },
    ];
    expect(contarPartesComVagaAberta(partes, agora)).toBe(1);
  });

  it('layout/home e /escalas dão o mesmo número para os mesmos dados', () => {
    const slots = [
      { startsAt: '2026-12-14T12:00:00Z', requiredCount: 1, assignments: st('PENDING_APPROVAL') },
      { startsAt: '2026-12-15T12:00:00Z', requiredCount: 1, assignments: st('CONFIRMED', 'DECLINED') },
      { startsAt: '2026-12-16T12:00:00Z', requiredCount: 1, assignments: st('PENDING') },
    ];
    expect(contarPartesComVagaAberta(slots, agora)).toBe(2);
    expect(contarVagasAbertas([{ slots }], agora)).toBe(2);
  });

  it('urgência continua exigindo que falte gente (parte completa com desmarcação não é urgente)', () => {
    const completa = { startsAt: '2026-12-14T12:00:00Z', requiredCount: 1, assignments: st('CONFIRMED'), desmarcadas: 1 };
    expect(temVagaUrgente([{ slots: [completa] }], agora)).toBe(false);
    const faltando = { ...completa, assignments: [] };
    expect(temVagaUrgente([{ slots: [faltando] }], agora)).toBe(true);
  });
});

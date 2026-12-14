import { describe, expect, it } from 'vitest';
import { getLocalDateString } from '@revezo/domain';
import { ordenarEscalasProximasPrimeiro, ordenarProgramasProximosPrimeiro } from '../src/lib/ordenacao-agenda';

const agora = new Date('2026-12-13T15:00:00Z'); // 12:00 em São Paulo

const esc = (id: string, start: string, end: string) => ({ id, slot: { startsAt: start, endsAt: end } });

describe('ordenacao-agenda', () => {
  it('minha escala: futuras em ordem crescente, depois as passadas da mais recente para a mais antiga', () => {
    const lista = [
      esc('passada-antiga', '2026-11-01T12:00:00Z', '2026-11-01T14:00:00Z'),
      esc('futura-longe', '2027-01-10T12:00:00Z', '2027-01-10T14:00:00Z'),
      esc('passada-recente', '2026-12-10T12:00:00Z', '2026-12-10T14:00:00Z'),
      esc('futura-perto', '2026-12-14T12:00:00Z', '2026-12-14T14:00:00Z'),
    ];
    expect(ordenarEscalasProximasPrimeiro(lista, agora).map((i) => i.id)).toEqual([
      'futura-perto',
      'futura-longe',
      'passada-recente',
      'passada-antiga',
    ]);
  });

  it('escala em andamento conta como próxima', () => {
    const lista = [esc('antiga', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z'), esc('agora', '2026-12-13T14:00:00Z', '2026-12-13T17:00:00Z')];
    expect(ordenarEscalasProximasPrimeiro(lista, agora).map((i) => i.id)).toEqual(['agora', 'antiga']);
  });

  it('programas: próximos primeiro (hoje inclusive, no fuso de São Paulo), passados depois', () => {
    const lista = [
      { id: 'p-passado', date: '2026-12-01T12:00:00Z' },
      { id: 'p-dia-seguinte', date: '2026-12-20T12:00:00Z' },
      // 01:00Z de 14/12 ainda é 22:00 de 13/12 em São Paulo: é hoje, não passado
      { id: 'p-hoje-noite', date: '2026-12-14T01:00:00Z' },
      { id: 'p-proximo', date: '2026-12-15T12:00:00Z' },
    ];
    expect(ordenarProgramasProximosPrimeiro(lista, agora).map((i) => i.id)).toEqual([
      'p-hoje-noite',
      'p-proximo',
      'p-dia-seguinte',
      'p-passado',
    ]);
  });

  it('"hoje" do fuso de São Paulo vira o dia só às 03:00 UTC', () => {
    expect(getLocalDateString(new Date('2026-12-14T02:30:00Z'), 'America/Sao_Paulo')).toBe('2026-12-13');
    expect(getLocalDateString(new Date('2026-12-14T03:30:00Z'), 'America/Sao_Paulo')).toBe('2026-12-14');
  });
});

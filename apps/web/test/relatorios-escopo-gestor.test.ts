import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GET as handleHistorico } from '../src/app/api/relatorios/historico-escalas/route';
import { GET as handleParticipacao } from '../src/app/api/relatorios/participacao/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

vi.mock('@revezo/db', () => ({
  prisma: {},
  recordAudit: vi.fn().mockResolvedValue({ id: 'audit-mock' }),
  getScheduleHistory: vi.fn().mockResolvedValue({
    events: [],
    pagination: { page: 1, limit: 50, totalCount: 0, totalPages: 0, hasMore: false },
  }),
  getDepartmentParticipationReport: vi.fn().mockResolvedValue({
    period: { from: '2026-07-01T00:00:00Z', to: '2026-10-05T00:00:00Z' },
    totals: {
      totalAssignments: 0,
      confirmedCount: 0,
      declinedCount: 0,
      substitutedCount: 0,
      pendingCount: 0,
      confirmationRate: 100,
    },
    volunteers: [],
    departments: [],
  }),
}));

type Perfil = {
  nome: string;
  ctx: Record<string, unknown>;
  /** Escopo esperado enviado ao banco quando não há filtro. undefined = sem restrição por departamento */
  escopoSemFiltro: string[] | undefined;
  /** departmentId de um departamento fora do escopo (gestor) */
  status403ForaDoEscopo: boolean;
};

const base = { status: 'ACTIVE' };

const perfis: Perfil[] = [
  {
    nome: 'ADMIN_MASTER',
    ctx: { ...base, id: 'u-admin', globalRole: 'ADMIN_MASTER', departmentMemberships: [] },
    escopoSemFiltro: undefined,
    status403ForaDoEscopo: false,
  },
  {
    nome: 'PASTOR',
    ctx: { ...base, id: 'u-pastor', globalRole: 'PASTOR', pastorChurchIds: ['igreja-1'], departmentMemberships: [] },
    escopoSemFiltro: undefined,
    status403ForaDoEscopo: false,
  },
  {
    nome: 'ANCIAO',
    ctx: { ...base, id: 'u-elder', globalRole: 'ELDER', churchId: 'igreja-1', departmentMemberships: [] },
    escopoSemFiltro: undefined,
    status403ForaDoEscopo: false,
  },
  {
    nome: 'GESTOR com 1 departamento',
    ctx: {
      ...base,
      id: 'u-g1',
      globalRole: 'USER',
      churchId: 'igreja-1',
      departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
    },
    escopoSemFiltro: ['dept-louvor'],
    status403ForaDoEscopo: true,
  },
  {
    nome: 'GESTOR com 2 departamentos',
    ctx: {
      ...base,
      id: 'u-g2',
      globalRole: 'USER',
      churchId: 'igreja-1',
      departmentMemberships: [
        { departmentId: 'dept-louvor', role: 'MANAGER' },
        { departmentId: 'dept-midia', role: 'MANAGER' },
        { departmentId: 'dept-infantil', role: 'MEMBER' },
      ],
    },
    // Departamento onde é só MEMBER nunca entra no escopo
    escopoSemFiltro: ['dept-louvor', 'dept-midia'],
    status403ForaDoEscopo: true,
  },
];

function autenticar(ctx: Record<string, unknown> | null) {
  vi.spyOn(authService, 'getSession').mockResolvedValue(ctx ? ({ userId: ctx.id } as any) : null);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
  // Admin global pode ficar sem igreja ativa; os demais perfis sempre operam dentro de uma congregação (fail closed).
  vi.spyOn(authService, 'getActiveChurchContext').mockResolvedValue({
    activeChurch: ctx?.globalRole === 'ADMIN_MASTER' ? null : { id: 'igreja-1' },
  } as any);
}

const rotas = [
  {
    nome: 'participacao',
    handler: handleParticipacao,
    url: 'http://localhost:3000/api/relatorios/participacao',
    chamada: () => vi.mocked(db.getDepartmentParticipationReport),
  },
  {
    nome: 'historico-escalas',
    handler: handleHistorico,
    url: 'http://localhost:3000/api/relatorios/historico-escalas',
    chamada: () => vi.mocked(db.getScheduleHistory),
  },
];

describe('S3: relatórios sempre restritos aos departamentos geridos (matriz por perfil)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  for (const rota of rotas) {
    describe(`/api/relatorios/${rota.nome}`, () => {
      for (const p of perfis) {
        it(`${p.nome}: sem filtro envia o escopo correto ao banco`, async () => {
          autenticar(p.ctx);
          const res = await rota.handler(new Request(rota.url));
          expect(res.status).toBe(200);
          const args = rota.chamada().mock.calls[0][0] as any;
          if (p.escopoSemFiltro === undefined) {
            expect(args.departmentIds).toBeUndefined();
            expect(args.departmentId).toBeUndefined();
          } else {
            // Nunca vazio e nunca "tudo": sempre a interseção com os departamentos geridos
            expect(args.departmentIds).toEqual(p.escopoSemFiltro);
          }
        });

        it(`${p.nome}: departmentId fora do escopo ${p.status403ForaDoEscopo ? 'é negado (403)' : 'é aceito'}`, async () => {
          autenticar(p.ctx);
          const res = await rota.handler(new Request(`${rota.url}?departmentId=dept-alheio`));
          expect(res.status).toBe(p.status403ForaDoEscopo ? 403 : 200);
          if (p.status403ForaDoEscopo) {
            expect(rota.chamada()).not.toHaveBeenCalled();
          }
        });
      }

      it('GESTOR com 2 departamentos: filtro dentro do escopo mantém a interseção', async () => {
        autenticar(perfis[4].ctx);
        const res = await rota.handler(new Request(`${rota.url}?departmentId=dept-midia`));
        expect(res.status).toBe(200);
        const args = rota.chamada().mock.calls[0][0] as any;
        expect(args.departmentId).toBe('dept-midia');
        expect(args.departmentIds).toEqual(['dept-louvor', 'dept-midia']);
      });

      it('GESTOR: departamento onde é apenas MEMBER é negado', async () => {
        autenticar(perfis[4].ctx);
        const res = await rota.handler(new Request(`${rota.url}?departmentId=dept-infantil`));
        expect(res.status).toBe(403);
      });

      it('MEMBRO comum (sem gestão) é negado', async () => {
        autenticar({
          ...base,
          id: 'u-membro',
          globalRole: 'USER',
          churchId: 'igreja-1',
          departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
        });
        const res = await rota.handler(new Request(rota.url));
        expect(res.status).toBe(403);
        expect(rota.chamada()).not.toHaveBeenCalled();
      });

      it('não autenticado recebe 401', async () => {
        autenticar(null);
        const res = await rota.handler(new Request(rota.url));
        expect(res.status).toBe(401);
      });
    });
  }
});

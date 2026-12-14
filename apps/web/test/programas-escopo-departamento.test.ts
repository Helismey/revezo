import { describe, expect, it, vi, beforeEach } from 'vitest';
import { POST as criarPrograma, DELETE as excluirPrograma } from '../src/app/api/programas/route';
import { POST as criarRecorrentes } from '../src/app/api/programas/recorrentes/route';
import { POST as clonarPrograma } from '../src/app/api/programas/clonar/route';
import * as authService from '../src/lib/auth-service';
import * as db from '@revezo/db';

const mocks = vi.hoisted(() => {
  const departamentos = [
    { id: 'dept-louvor', churchId: 'igreja-1' },
    { id: 'dept-midia', churchId: 'igreja-1' },
    { id: 'dept-outra', churchId: 'igreja-2' },
  ];
  const funcoes = [
    { id: 'fn-bateria', departmentId: 'dept-louvor' },
    { id: 'fn-camera', departmentId: 'dept-midia' },
  ];
  const tx = {
    program: { create: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  return { departamentos, funcoes, tx };
});

vi.mock('@revezo/db', () => ({
  prisma: {
    department: {
      findMany: vi.fn(async ({ where }: any) =>
        mocks.departamentos.filter((d) => where.id.in.includes(d.id))
      ),
    },
    departmentFunction: {
      findMany: vi.fn(async ({ where }: any) => mocks.funcoes.filter((f) => where.id.in.includes(f.id))),
    },
    program: { findUnique: vi.fn() },
    $transaction: vi.fn(async (cb: any) => cb(mocks.tx)),
  },
  createBatchProgramsWithAudit: vi.fn().mockResolvedValue({ createdCount: 1, recurrenceGroupId: 'grp-1' }),
}));

const ativo = { status: 'ACTIVE' };

const perfis = {
  admin: { ...ativo, id: 'u-admin', globalRole: 'ADMIN_MASTER', departmentMemberships: [] },
  pastor: {
    ...ativo,
    id: 'u-pastor',
    globalRole: 'PASTOR',
    pastorChurchIds: ['igreja-1'],
    departmentMemberships: [],
  },
  anciao: { ...ativo, id: 'u-elder', globalRole: 'ELDER', churchId: 'igreja-1', departmentMemberships: [] },
  gestorLouvor: {
    ...ativo,
    id: 'u-g-louvor',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MANAGER' }],
  },
  gestorLouvorEMidia: {
    ...ativo,
    id: 'u-g-ambos',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [
      { departmentId: 'dept-louvor', role: 'MANAGER' },
      { departmentId: 'dept-midia', role: 'MANAGER' },
    ],
  },
  gestorMidia: {
    ...ativo,
    id: 'u-g-midia',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-midia', role: 'MANAGER' }],
  },
  membro: {
    ...ativo,
    id: 'u-membro',
    globalRole: 'USER',
    churchId: 'igreja-1',
    departmentMemberships: [{ departmentId: 'dept-louvor', role: 'MEMBER' }],
  },
} as const;

type Nome = keyof typeof perfis;

function autenticar(nome: Nome, igrejaAtiva: string | null = 'igreja-1') {
  const ctx = perfis[nome];
  vi.spyOn(authService, 'getSession').mockResolvedValue({ userId: ctx.id } as any);
  vi.spyOn(authService, 'getCurrentUserContext').mockResolvedValue(ctx as any);
  vi.spyOn(authService, 'getActiveChurchContext').mockResolvedValue({
    activeChurch: igrejaAtiva ? { id: igrejaAtiva } : null,
  } as any);
}

function post(url: string, body: unknown) {
  return new Request(url, { method: 'POST', body: JSON.stringify(body) });
}

const slot = (departmentId: string, functionId?: string) => ({
  title: 'Parte',
  departmentId,
  functionId: functionId ?? null,
  startsAt: '2026-12-20T13:00:00.000Z',
  endsAt: '2026-12-20T14:00:00.000Z',
  requiredCount: 1,
});

const corpoCriar = (departmentIds: string[], slots: unknown[]) => ({
  title: 'Culto de Domingo',
  date: '2026-12-20T13:00:00.000Z',
  departmentIds,
  slots,
});

const slotTpl = (departmentId: string, functionId?: string) => ({
  title: 'Parte',
  departmentId,
  functionId: functionId ?? null,
  startTime: '09:00',
  endTime: '10:00',
  requiredCount: 1,
});

const corpoRecorrente = (departmentIds: string[], slots: unknown[]) => ({
  title: 'Culto de Domingo',
  departmentIds,
  time: '09:00',
  recurrence: { mode: 'DAILY_RANGE', startDate: '2026-12-20', endDate: '2026-12-21' },
  slots,
});

describe('S4: programas validados no servidor contra departamentos e igreja do ator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tx.program.create.mockResolvedValue({ id: 'prog-novo', title: 'Culto de Domingo' });
  });

  const rotas = [
    {
      nome: 'POST /api/programas',
      chamar: (b: any) => criarPrograma(post('http://x/api/programas', b)),
      corpo: corpoCriar,
      slot,
      efeito: () => mocks.tx.program.create,
    },
    {
      nome: 'POST /api/programas/recorrentes',
      chamar: (b: any) => criarRecorrentes(post('http://x/api/programas/recorrentes', b)),
      corpo: corpoRecorrente,
      slot: slotTpl,
      efeito: () => vi.mocked(db.createBatchProgramsWithAudit),
    },
  ];

  for (const r of rotas) {
    describe(r.nome, () => {
      const permitidos: Nome[] = ['admin', 'pastor', 'anciao', 'gestorLouvor', 'gestorLouvorEMidia'];
      const negados: Nome[] = ['gestorMidia', 'membro'];

      for (const nome of permitidos) {
        it(`${nome}: cria programa do departamento Louvor`, async () => {
          autenticar(nome);
          const res = await r.chamar(r.corpo(['dept-louvor'], [r.slot('dept-louvor', 'fn-bateria')]));
          expect(res.status).toBe(200);
          expect(r.efeito()).toHaveBeenCalledTimes(1);
        });
      }

      for (const nome of negados) {
        it(`${nome}: é negado para o departamento Louvor`, async () => {
          autenticar(nome);
          const res = await r.chamar(r.corpo(['dept-louvor'], [r.slot('dept-louvor')]));
          expect(res.status).toBe(403);
          expect(r.efeito()).not.toHaveBeenCalled();
        });
      }

      it('gestor do Louvor NÃO cria programa que inclui o departamento Mídia (todos, não "algum")', async () => {
        autenticar('gestorLouvor');
        const res = await r.chamar(r.corpo(['dept-louvor', 'dept-midia'], [r.slot('dept-louvor')]));
        expect(res.status).toBe(403);
        expect(r.efeito()).not.toHaveBeenCalled();
      });

      it('gestor do Louvor NÃO injeta slot de Mídia com departmentIds contendo só Louvor', async () => {
        autenticar('gestorLouvor');
        const res = await r.chamar(r.corpo(['dept-louvor'], [r.slot('dept-midia')]));
        expect(res.status).toBe(400);
        expect(r.efeito()).not.toHaveBeenCalled();
      });

      it('slot fora de departmentIds é rejeitado até para ADMIN_MASTER', async () => {
        autenticar('admin');
        const res = await r.chamar(r.corpo(['dept-louvor'], [r.slot('dept-midia')]));
        expect(res.status).toBe(400);
        expect(r.efeito()).not.toHaveBeenCalled();
      });

      it('gestor dos dois departamentos cria programa multidepartamental', async () => {
        autenticar('gestorLouvorEMidia');
        const res = await r.chamar(
          r.corpo(['dept-louvor', 'dept-midia'], [r.slot('dept-louvor'), r.slot('dept-midia', 'fn-camera')])
        );
        expect(res.status).toBe(200);
      });

      it('departamento inexistente é negado', async () => {
        autenticar('admin');
        const res = await r.chamar(r.corpo(['dept-fantasma'], [r.slot('dept-fantasma')]));
        expect(res.status).toBe(403);
        expect(r.efeito()).not.toHaveBeenCalled();
      });

      it('departamento de OUTRA igreja é negado (admin, pastor e ancião com igreja ativa diferente)', async () => {
        for (const nome of ['admin', 'pastor', 'anciao'] as Nome[]) {
          vi.clearAllMocks();
          autenticar(nome);
          const res = await r.chamar(r.corpo(['dept-outra'], [r.slot('dept-outra')]));
          expect(res.status, nome).toBe(403);
          expect(r.efeito()).not.toHaveBeenCalled();
        }
      });

      it('pastor sem igreja ativa não cria em departamento de igreja fora da sua jurisdição', async () => {
        autenticar('pastor', null);
        const res = await r.chamar(r.corpo(['dept-outra'], [r.slot('dept-outra')]));
        expect(res.status).toBe(403);
        expect(r.efeito()).not.toHaveBeenCalled();
      });

      it('função de outro departamento no slot é rejeitada', async () => {
        autenticar('gestorLouvor');
        const res = await r.chamar(r.corpo(['dept-louvor'], [r.slot('dept-louvor', 'fn-camera')]));
        expect(res.status).toBe(400);
        expect(r.efeito()).not.toHaveBeenCalled();
      });
    });
  }

  describe('DELETE /api/programas', () => {
    const programa = (createdByRole: string | null, departamentos = ['dept-louvor', 'dept-midia']) => ({
      id: 'prog-1',
      title: 'Culto',
      churchId: 'igreja-1',
      createdByRole,
      departments: departamentos.map((departmentId) => ({ departmentId })),
      slots: departamentos.map((departmentId) => ({ departmentId })),
    });
    const excluir = () => excluirPrograma(new Request('http://x/api/programas?id=prog-1', { method: 'DELETE' }));

    const matriz: [Nome, number][] = [
      ['admin', 200],
      ['pastor', 200],
      ['anciao', 200],
      ['gestorLouvorEMidia', 200],
      ['gestorLouvor', 403], // só gere 1 dos 2 departamentos envolvidos
      ['gestorMidia', 403],
      ['membro', 403],
    ];

    for (const [nome, status] of matriz) {
      it(`programa multidepartamental (Louvor+Mídia) criado por USER: ${nome} => ${status}`, async () => {
        vi.mocked(db.prisma.program.findUnique).mockResolvedValue(programa('USER') as any);
        autenticar(nome);
        const res = await excluir();
        expect(res.status).toBe(status);
        if (status === 403) expect(mocks.tx.program.delete).not.toHaveBeenCalled();
        else expect(mocks.tx.program.delete).toHaveBeenCalled();
      });
    }

    it('slot em departamento fora da lista do programa também exige autoridade sobre ele', async () => {
      vi.mocked(db.prisma.program.findUnique).mockResolvedValue({
        ...programa('USER', ['dept-louvor']),
        slots: [{ departmentId: 'dept-louvor' }, { departmentId: 'dept-midia' }],
      } as any);
      autenticar('gestorLouvor');
      const res = await excluir();
      expect(res.status).toBe(403);
    });

    it('nível hierárquico superior continua protegendo: ancião não exclui programa criado por PASTOR', async () => {
      vi.mocked(db.prisma.program.findUnique).mockResolvedValue(programa('PASTOR') as any);
      autenticar('anciao');
      expect((await excluir()).status).toBe(403);
      autenticar('gestorLouvorEMidia');
      expect((await excluir()).status).toBe(403);
      autenticar('pastor');
      expect((await excluir()).status).toBe(200);
    });
  });

  describe('POST /api/programas/clonar', () => {
    const original = {
      id: 'prog-1',
      title: 'Culto',
      date: new Date('2026-12-13T13:00:00.000Z'),
      churchId: 'igreja-1',
      departments: [{ departmentId: 'dept-louvor' }, { departmentId: 'dept-midia' }],
      slots: [
        {
          title: 'Parte',
          departmentId: 'dept-louvor',
          functionId: null,
          startsAt: new Date('2026-12-13T13:00:00.000Z'),
          endsAt: new Date('2026-12-13T14:00:00.000Z'),
          requiredCount: 1,
        },
      ],
    };
    const clonar = () =>
      clonarPrograma(post('http://x/api/programas/clonar', { programId: 'prog-1', targetDate: '2026-12-20' }));

    const matriz: [Nome, number][] = [
      ['admin', 200],
      ['pastor', 200],
      ['anciao', 200],
      ['gestorLouvorEMidia', 200],
      ['gestorLouvor', 403],
      ['gestorMidia', 403],
      ['membro', 403],
    ];

    for (const [nome, status] of matriz) {
      it(`clonar programa Louvor+Mídia: ${nome} => ${status}`, async () => {
        vi.mocked(db.prisma.program.findUnique).mockResolvedValue(original as any);
        autenticar(nome);
        const res = await clonar();
        expect(res.status).toBe(status);
        if (status === 403) expect(mocks.tx.program.create).not.toHaveBeenCalled();
      });
    }
  });
});

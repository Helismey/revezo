import type { BrowserContext } from '@playwright/test';
import { generateMockSessionToken } from './auth.js';

/**
 * Fixtures e sessões dos testes de contagem de cliques (`e2e/cliques.spec.ts`).
 *
 * Reaproveita `generateMockSessionToken` de `auth.ts`, mas NÃO usa `injectAuthSession`: aquele
 * helper faz `upsert` do usuário e reescreve o papel global (só conhece ADMIN_MASTER/USER), o que
 * corromperia pastor e ancião do seed. Aqui o usuário já existe (seed do banco) e a sessão é
 * montada com os dados reais dele.
 *
 * Pré-requisito: banco migrado e populado com `pnpm db:seed` (contas `*@igreja.local`, senha
 * `IgrejaForte123!`, mas o login é por cookie assinado, sem digitar senha). Como os fluxos GRAVAM
 * dados, use um banco só para isso (ver `docs/cliques.md`).
 */

/** Contas do seed (`packages/db/src/seed.ts`). */
export const CONTAS = {
  admin: 'admin@igreja.local',
  pastor: 'pastor@igreja.local',
  anciao: 'anciao.central@igreja.local',
  gestor: 'gestor.louvor@igreja.local',
  voluntario: 'beatriz@igreja.local',
  colega: 'daniel@igreja.local',
} as const;

export type Conta = keyof typeof CONTAS;

const PREFIXO = 'Cliques';

type Db = typeof import('../../packages/db/dist/index.js');

async function db() {
  const mod: Db = await import('../../packages/db/dist/index.js');
  return mod.prisma;
}

/** Os fluxos gravam dados: recusa rodar em banco que não pareça de teste. */
export function bancoPermitido(): { ok: boolean; motivo?: string } {
  const url = process.env.DATABASE_URL;
  if (!url) return { ok: false, motivo: 'DATABASE_URL não definida (fluxos exigem banco com seed)' };
  if (process.env.CLIQUES_PERMITIR_QUALQUER_BANCO === '1') return { ok: true };
  const nome = url.split('/').pop()?.split('?')[0] ?? '';
  if (!/(test|e2e|cliques)/i.test(nome)) {
    return {
      ok: false,
      motivo: `o banco "${nome}" não parece de teste (o nome precisa conter test, e2e ou cliques; ou defina CLIQUES_PERMITIR_QUALQUER_BANCO=1)`,
    };
  }
  return { ok: true };
}

/** Autentica o contexto como uma conta do seed, sem upsert e sem tocar no papel global. */
export async function entrarComo(context: BrowserContext, conta: Conta, domain = 'localhost') {
  const prisma = await db();
  const user = await prisma.user.findUnique({ where: { email: CONTAS[conta] } });
  if (!user) throw new Error(`Conta ${CONTAS[conta]} não existe: rode "pnpm db:seed" no banco de teste.`);
  const token = generateMockSessionToken({
    userId: user.id,
    name: user.name,
    email: user.email,
    globalRole: user.globalRole as 'ADMIN_MASTER' | 'USER',
    status: user.status as 'ACTIVE',
  });
  await context.addCookies([
    { name: 'revezo_sess', value: token, domain, path: '/', httpOnly: true, sameSite: 'Lax' },
  ]);
  return user;
}

async function contexto() {
  const prisma = await db();
  const igreja = await prisma.church.findUniqueOrThrow({ where: { slug: 'esperanca-viva-central' } });
  const louvor = await prisma.department.findFirstOrThrow({
    where: { churchId: igreja.id, name: { contains: 'Louvor' } },
  });
  const usuario = async (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });
  return { prisma, igreja, louvor, usuario };
}

/** Remove tudo que fixtures anteriores criaram (programas "Cliques ..." e dados dependentes). */
export async function limparFixtures() {
  const prisma = await db();
  const programas = await prisma.program.findMany({
    where: { title: { startsWith: PREFIXO } },
    select: { id: true },
  });
  const ids = programas.map((p) => p.id);
  const slots = await prisma.programSlot.findMany({ where: { programId: { in: ids } }, select: { id: true } });
  const slotIds = slots.map((s) => s.id);
  const atribuicoes = await prisma.assignment.findMany({ where: { slotId: { in: slotIds } }, select: { id: true } });
  const atribIds = atribuicoes.map((a) => a.id);

  await prisma.swapRequest.deleteMany({ where: { assignmentId: { in: atribIds } } });
  await prisma.notificationLog.deleteMany({ where: { assignmentId: { in: atribIds } } }).catch(() => undefined);
  await prisma.assignment.deleteMany({ where: { id: { in: atribIds } } });
  await prisma.programSlot.deleteMany({ where: { id: { in: slotIds } } });
  await prisma.programDepartment.deleteMany({ where: { programId: { in: ids } } });
  await prisma.program.deleteMany({ where: { id: { in: ids } } });

  // Indisponibilidades e cadastros pendentes criados pelos testes
  const voluntario = await prisma.user.findUnique({ where: { email: CONTAS.voluntario } });
  if (voluntario) {
    await prisma.availability.deleteMany({ where: { userId: voluntario.id, kind: 'UNAVAILABLE_PERIOD' } });
  }
}

/**
 * Empurra para daqui a ~60 dias os programas futuros do seed (e as partes deles), para que o
 * programa da fixture seja o próximo e não haja vaga urgente (próximos 7 dias) na igreja. Modela
 * "a igreja está em dia, só falta montar o próximo programa". Idempotente: só mexe no que cai
 * antes de 30 dias. Só para banco de teste.
 */
export async function afastarProgramasDoSeed() {
  const { prisma, igreja } = await contexto();
  const DIA = 24 * 60 * 60 * 1000;
  const agora = Date.now();
  const programas = await prisma.program.findMany({
    where: {
      churchId: igreja.id,
      NOT: { title: { startsWith: PREFIXO } },
      date: { gte: new Date(agora - DIA), lt: new Date(agora + 30 * DIA) },
    },
    include: { slots: true },
  });
  for (const p of programas) {
    await prisma.program.update({ where: { id: p.id }, data: { date: new Date(p.date.getTime() + 60 * DIA) } });
    for (const sl of p.slots) {
      await prisma.programSlot.update({
        where: { id: sl.id },
        data: { startsAt: new Date(sl.startsAt.getTime() + 60 * DIA), endsAt: new Date(sl.endsAt.getTime() + 60 * DIA) },
      });
    }
  }
}

function diaFuturo(dias: number, hora = 19) {
  const d = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
  d.setHours(hora, 0, 0, 0);
  return d;
}

/**
 * Programa futuro na igreja Central, com `partes` vagas de Louvor, criado "agora" (data bem
 * depois dos programas do seed, para não ser o primeiro da lista, como um programa recém-criado).
 */
export async function criarPrograma(opts: { partes?: number; diasAFrente?: number; titulo?: string } = {}) {
  const { prisma, igreja, louvor, usuario } = await contexto();
  const gestor = await usuario(CONTAS.gestor);
  const partes = opts.partes ?? 1;
  const inicio = diaFuturo(opts.diasAFrente ?? 12);
  const fim = new Date(inicio.getTime() + 2 * 60 * 60 * 1000);

  const programa = await prisma.program.create({
    data: {
      churchId: igreja.id,
      title: opts.titulo ?? `${PREFIXO} ${Date.now()}`,
      date: inicio,
      createdById: gestor.id,
      createdByRole: 'USER',
      departments: { create: { departmentId: louvor.id } },
      slots: {
        create: Array.from({ length: partes }, (_, i) => ({
          departmentId: louvor.id,
          title: `Parte ${i + 1} Cliques`,
          startsAt: new Date(inicio.getTime() + i * 3 * 60 * 60 * 1000),
          endsAt: new Date(fim.getTime() + i * 3 * 60 * 60 * 1000),
          requiredCount: 1,
        })),
      },
    },
    include: { slots: { orderBy: { startsAt: 'asc' } } },
  });
  return programa;
}

/** Cria uma atribuição para uma conta do seed. */
export async function atribuir(
  conta: Conta,
  slotId: string,
  status: 'PENDING' | 'CONFIRMED' | 'PENDING_APPROVAL' | 'DECLINED',
  declinedReason?: string,
) {
  const { prisma, usuario } = await contexto();
  const user = await usuario(CONTAS[conta]);
  return prisma.assignment.create({
    data: { slotId, userId: user.id, status, declinedReason: declinedReason ?? null },
  });
}

/** Pedido de troca já aguardando o gestor (PENDING_MANAGER), do voluntário para o colega. */
export async function criarTrocaPendenteDoGestor(assignmentId: string) {
  const { prisma, usuario } = await contexto();
  const solicitante = await usuario(CONTAS.voluntario);
  const colega = await usuario(CONTAS.colega);
  return prisma.swapRequest.create({
    data: {
      assignmentId,
      requesterId: solicitante.id,
      targetUserId: colega.id,
      status: 'PENDING_MANAGER',
      reason: 'Viagem (fixture de cliques)',
    },
  });
}

/** Cadastro pendente na igreja Central (para aprovação de cadastro). */
export async function criarCadastroPendente() {
  const { prisma, igreja } = await contexto();
  const email = 'pendente.cliques@igreja.local';
  await prisma.user.upsert({
    where: { email },
    update: { status: 'PENDING', churchId: igreja.id },
    create: {
      name: 'Pendente Cliques',
      email,
      passwordHash: 'e2e-sem-login',
      globalRole: 'USER',
      status: 'PENDING',
      churchId: igreja.id,
    },
  });
  // Sem vínculo a departamento: a aprovação cria o vínculo.
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.departmentMember.deleteMany({ where: { userId: u.id } });
  return u;
}

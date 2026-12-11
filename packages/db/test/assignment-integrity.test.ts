/**
 * Integridade de Assignment contra PostgreSQL real (ADR-004 e ADR-025).
 * Cobre os 6 pontos de escrita, a constraint @@unique([slotId, userId]) e a
 * concorrência real (Promise.all). Sem mocks de banco ou de Prisma.
 *
 * Datas fixas em 2027 (futuro) para não depender do relógio. Horário base 15:00Z = 12:00 em
 * America/Sao_Paulo, longe da virada de dia.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prisma } from '../src/client.js';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: vi.fn(), delete: vi.fn(), set: vi.fn() })),
}));

import {
  assignMemberWithLock,
  applyAutoScheduleWithLock,
  adjustAndApproveScheduleAssignmentWithAudit,
  respondSwapRequestWithAudit,
  approveSwapRequestWithLock,
  declineWithAutoSubstitution,
} from '../src/transactions.js';
import {
  AssignmentDuplicateError,
  isAssignmentUniqueViolation,
  sortedUniqueUserIds,
} from '../src/transactions/helpers.js';
import {
  resetDatabase,
  createTestChurch,
  createTestUser,
  createTestDepartment,
} from './test-helper.js';

// Cenários de concorrência criam muitos registros reais: timeout maior que o padrão de 5s.
vi.setConfig({ testTimeout: 60_000 });

const H = 60 * 60 * 1000;
const BASE = new Date('2027-03-07T15:00:00Z').getTime();

function at(hoursFromBase: number, durationHours = 1) {
  return {
    startsAt: new Date(BASE + hoursFromBase * H),
    endsAt: new Date(BASE + (hoursFromBase + durationHours) * H),
  };
}

async function makeWorld() {
  const church = await createTestChurch();
  const dept = await createTestDepartment(church.id);
  const program = await prisma.program.create({
    data: {
      churchId: church.id,
      title: 'Culto de Teste',
      date: new Date(BASE),
      departments: { create: { departmentId: dept.id } },
    },
  });
  const admin = await createTestUser({ churchId: church.id, globalRole: 'ADMIN_MASTER' });
  return { church, dept, program, admin };
}

async function makeSlot(
  world: Awaited<ReturnType<typeof makeWorld>>,
  hoursFromBase: number,
  durationHours = 1
) {
  return prisma.programSlot.create({
    data: {
      programId: world.program.id,
      departmentId: world.dept.id,
      title: `Slot +${hoursFromBase}h`,
      ...at(hoursFromBase, durationHours),
      requiredCount: 1,
    },
  });
}

async function makeMember(world: Awaited<ReturnType<typeof makeWorld>>, name?: string) {
  const user = await createTestUser({ churchId: world.church.id, name });
  await prisma.departmentMember.create({
    data: { userId: user.id, departmentId: world.dept.id, role: 'MEMBER' },
  });
  return user;
}

async function activeAssignmentsOf(userId: string) {
  return prisma.assignment.findMany({
    where: { userId, status: { in: ['PENDING', 'CONFIRMED', 'PENDING_APPROVAL'] } },
  });
}

describe('Integridade de Assignment (banco real)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  describe('Constraint @@unique([slotId, userId]) (ADR-025)', () => {
    it('o banco rejeita duas linhas (slotId, userId), mesmo com status diferente', async () => {
      const w = await makeWorld();
      const slot = await makeSlot(w, 0);
      const user = await makeMember(w);

      await prisma.assignment.create({ data: { slotId: slot.id, userId: user.id, status: 'DECLINED' } });

      let caught: unknown;
      try {
        await prisma.assignment.create({ data: { slotId: slot.id, userId: user.id, status: 'PENDING' } });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeDefined();
      expect(isAssignmentUniqueViolation(caught)).toBe(true);
      expect(await prisma.assignment.count({ where: { slotId: slot.id, userId: user.id } })).toBe(1);
    });

    it('P2002 de outra tabela não é confundido com duplicidade de escala', async () => {
      const w = await makeWorld();
      const a = await createTestUser({ churchId: w.church.id, email: 'dup@igreja.local' });
      expect(a).toBeDefined();
      let caught: unknown;
      try {
        await createTestUser({ churchId: w.church.id, email: 'dup@igreja.local' });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeDefined();
      expect(isAssignmentUniqueViolation(caught)).toBe(false);
    });

    it('AssignmentDuplicateError tem mensagem amigável em pt-BR, sem detalhes de banco', () => {
      const err = new AssignmentDuplicateError();
      expect(err.message).toMatch(/já possui registro/i);
      expect(err.message).not.toMatch(/unique|constraint|prisma|P2002/i);
    });

    it('reatribuir quem tinha recusado a mesma vaga reativa a linha existente (sem violar a constraint)', async () => {
      const w = await makeWorld();
      const slot = await makeSlot(w, 0);
      const user = await makeMember(w);
      const old = await prisma.assignment.create({
        data: { slotId: slot.id, userId: user.id, status: 'DECLINED', declinedReason: 'Viagem' },
      });

      const result = await assignMemberWithLock({ slotId: slot.id, userId: user.id, actorId: w.admin.id });

      expect(result.id).toBe(old.id);
      expect(result.status).toBe('PENDING');
      expect(result.declinedReason).toBeNull();
      expect(await prisma.assignment.count({ where: { slotId: slot.id, userId: user.id } })).toBe(1);
    });

    it('ordem de locks é determinística: ids ordenados e sem repetição', () => {
      expect(sortedUniqueUserIds(['b', 'a', 'b', 'c', 'a'])).toEqual(['a', 'b', 'c']);
      expect(sortedUniqueUserIds(['z', 'a'])).toEqual(sortedUniqueUserIds(['a', 'z']));
    });
  });

  describe('Concorrência real em assignMemberWithLock', () => {
    it('duas atribuições simultâneas da mesma pessoa à MESMA vaga resultam em uma só', async () => {
      const w = await makeWorld();
      const slot = await makeSlot(w, 0);
      const user = await makeMember(w);

      const results = await Promise.allSettled([
        assignMemberWithLock({ slotId: slot.id, userId: user.id, actorId: w.admin.id }),
        assignMemberWithLock({ slotId: slot.id, userId: user.id, actorId: w.admin.id }),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(rejected).toHaveLength(1);
      expect(String(rejected[0].reason?.message)).not.toMatch(/unique constraint|prisma|P2002/i);
      expect(await prisma.assignment.count({ where: { slotId: slot.id, userId: user.id } })).toBe(1);
    });

    it('duas atribuições simultâneas em horários sobrepostos: só uma sucede', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2); // 1h de sobreposição
      const user = await makeMember(w);

      const results = await Promise.allSettled([
        assignMemberWithLock({ slotId: s1.id, userId: user.id, actorId: w.admin.id }),
        assignMemberWithLock({ slotId: s2.id, userId: user.id, actorId: w.admin.id }),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await activeAssignmentsOf(user.id)).toHaveLength(1);
    });

    it('três atribuições simultâneas no mesmo dia (sem sobreposição): a terceira falha (limite 2/dia)', async () => {
      const w = await makeWorld();
      const slots = await Promise.all([makeSlot(w, 0), makeSlot(w, 2), makeSlot(w, 4)]);
      const user = await makeMember(w);

      const results = await Promise.allSettled(
        slots.map((s) => assignMemberWithLock({ slotId: s.id, userId: user.id, actorId: w.admin.id }))
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
      expect(await activeAssignmentsOf(user.id)).toHaveLength(2);
    });

    it('vários gestores em paralelo: nenhuma pessoa termina com sobreposição', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 3);
      const s2 = await makeSlot(w, 1, 3);
      const s3 = await makeSlot(w, 2, 3);
      const users = [await makeMember(w), await makeMember(w)];

      await Promise.allSettled(
        users.flatMap((u) =>
          [s1, s2, s3].map((s) => assignMemberWithLock({ slotId: s.id, userId: u.id, actorId: w.admin.id }))
        )
      );

      for (const u of users) {
        expect(await activeAssignmentsOf(u.id)).toHaveLength(1);
      }
    });
  });

  describe('assignMemberWithLock considera PENDING_APPROVAL', () => {
    it('bloqueia conflito com escala aguardando aprovação', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const user = await makeMember(w);
      await prisma.assignment.create({ data: { slotId: s1.id, userId: user.id, status: 'PENDING_APPROVAL' } });

      await expect(
        assignMemberWithLock({ slotId: s2.id, userId: user.id, actorId: w.admin.id })
      ).rejects.toThrow(/já tem uma escala nesse horário/);
    });
  });

  describe('applyAutoScheduleWithLock', () => {
    it('ignora item em conflito com escala PENDING_APPROVAL e respeita o limite diário', async () => {
      const w = await makeWorld();
      const sBusy = await makeSlot(w, 0, 2);
      const sOverlap = await makeSlot(w, 1, 2);
      const user = await makeMember(w);
      await prisma.assignment.create({ data: { slotId: sBusy.id, userId: user.id, status: 'PENDING_APPROVAL' } });

      await applyAutoScheduleWithLock({
        programId: w.program.id,
        assignments: [{ slotId: sOverlap.id, userId: user.id }],
        actorId: w.admin.id,
      });

      expect(await activeAssignmentsOf(user.id)).toHaveLength(1);
    });

    it('duas aplicações simultâneas para a mesma pessoa em horários sobrepostos: uma escala só', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const user = await makeMember(w);

      await Promise.allSettled([
        applyAutoScheduleWithLock({
          programId: w.program.id,
          assignments: [{ slotId: s1.id, userId: user.id }],
          actorId: w.admin.id,
        }),
        applyAutoScheduleWithLock({
          programId: w.program.id,
          assignments: [{ slotId: s2.id, userId: user.id }],
          actorId: w.admin.id,
        }),
      ]);

      expect(await activeAssignmentsOf(user.id)).toHaveLength(1);
    });

    it('lotes em ordens opostas de usuários não geram deadlock', async () => {
      const w = await makeWorld();
      const slots = await Promise.all([makeSlot(w, 0), makeSlot(w, 24), makeSlot(w, 48), makeSlot(w, 72)]);
      const a = await makeMember(w);
      const b = await makeMember(w);

      for (let i = 0; i < 5; i++) {
        const results = await Promise.allSettled([
          applyAutoScheduleWithLock({
            programId: w.program.id,
            assignments: [
              { slotId: slots[0].id, userId: a.id },
              { slotId: slots[1].id, userId: b.id },
            ],
            actorId: w.admin.id,
          }),
          applyAutoScheduleWithLock({
            programId: w.program.id,
            assignments: [
              { slotId: slots[2].id, userId: b.id },
              { slotId: slots[3].id, userId: a.id },
            ],
            actorId: w.admin.id,
          }),
        ]);
        for (const r of results) {
          if (r.status === 'rejected') {
            expect(String(r.reason?.message ?? r.reason)).not.toMatch(/deadlock/i);
          }
        }
        await prisma.assignment.deleteMany({});
      }
    });
  });

  describe('adjustAndApproveScheduleAssignmentWithAudit', () => {
    it('rejeita novo titular com conflito em escala PENDING_APPROVAL e com limite diário', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const original = await makeMember(w);
      const novo = await makeMember(w);
      await prisma.assignment.create({ data: { slotId: s1.id, userId: novo.id, status: 'PENDING_APPROVAL' } });
      const toAdjust = await prisma.assignment.create({
        data: { slotId: s2.id, userId: original.id, status: 'PENDING_APPROVAL' },
      });

      await expect(
        adjustAndApproveScheduleAssignmentWithAudit({
          assignmentId: toAdjust.id,
          newUserId: novo.id,
          actorId: w.admin.id,
        })
      ).rejects.toThrow(/já tem uma escala nesse horário/);
    });

    it('dois ajustes simultâneos para o mesmo novo titular em horários sobrepostos: só um passa', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const o1 = await makeMember(w);
      const o2 = await makeMember(w);
      const novo = await makeMember(w);
      const a1 = await prisma.assignment.create({ data: { slotId: s1.id, userId: o1.id, status: 'PENDING_APPROVAL' } });
      const a2 = await prisma.assignment.create({ data: { slotId: s2.id, userId: o2.id, status: 'PENDING_APPROVAL' } });

      const results = await Promise.allSettled([
        adjustAndApproveScheduleAssignmentWithAudit({ assignmentId: a1.id, newUserId: novo.id, actorId: w.admin.id }),
        adjustAndApproveScheduleAssignmentWithAudit({ assignmentId: a2.id, newUserId: novo.id, actorId: w.admin.id }),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await activeAssignmentsOf(novo.id)).toHaveLength(1);
    });

    it('novo titular que já tem linha (recusada) na mesma vaga recebe erro amigável', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0);
      const original = await makeMember(w);
      const novo = await makeMember(w);
      await prisma.assignment.create({ data: { slotId: s1.id, userId: novo.id, status: 'DECLINED' } });
      const toAdjust = await prisma.assignment.create({
        data: { slotId: s1.id, userId: original.id, status: 'PENDING_APPROVAL' },
      });

      await expect(
        adjustAndApproveScheduleAssignmentWithAudit({
          assignmentId: toAdjust.id,
          newUserId: novo.id,
          actorId: w.admin.id,
        })
      ).rejects.toBeInstanceOf(AssignmentDuplicateError);
    });
  });

  describe('Trocas (respondSwapRequestWithAudit e approveSwapRequestWithLock)', () => {
    async function openSwap(
      w: Awaited<ReturnType<typeof makeWorld>>,
      assignmentId: string,
      requesterId: string,
      targetUserId: string | null,
      status: 'PENDING_TARGET' | 'PENDING_MANAGER',
      targetAssignmentId?: string
    ) {
      return prisma.swapRequest.create({
        data: { assignmentId, requesterId, targetUserId, status, targetAssignmentId },
      });
    }

    it('respondSwap: aceite é negado se o alvo tem escala PENDING_APPROVAL sobreposta', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const requester = await makeMember(w);
      const target = await makeMember(w);
      const asg = await prisma.assignment.create({ data: { slotId: s1.id, userId: requester.id, status: 'CONFIRMED' } });
      await prisma.assignment.create({ data: { slotId: s2.id, userId: target.id, status: 'PENDING_APPROVAL' } });
      const swap = await openSwap(w, asg.id, requester.id, target.id, 'PENDING_TARGET');

      await expect(
        respondSwapRequestWithAudit({ swapRequestId: swap.id, userId: target.id, action: 'ACCEPT' })
      ).rejects.toThrow();
      const after = await prisma.swapRequest.findUnique({ where: { id: swap.id } });
      expect(after?.status).toBe('PENDING_TARGET');
    });

    it('approveSwap: aprovação é negada se o substituto passou a ter conflito (PENDING_APPROVAL)', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const requester = await makeMember(w);
      const target = await makeMember(w);
      const asg = await prisma.assignment.create({ data: { slotId: s1.id, userId: requester.id, status: 'CONFIRMED' } });
      await prisma.assignment.create({ data: { slotId: s2.id, userId: target.id, status: 'PENDING_APPROVAL' } });
      const swap = await openSwap(w, asg.id, requester.id, target.id, 'PENDING_MANAGER');

      await expect(
        approveSwapRequestWithLock({ swapRequestId: swap.id, reviewerId: w.admin.id, action: 'APPROVE' })
      ).rejects.toThrow();
      const unchanged = await prisma.assignment.findUnique({ where: { id: asg.id } });
      expect(unchanged?.userId).toBe(requester.id);
    });

    it('duas aprovações simultâneas para o mesmo substituto em horários sobrepostos: só uma passa', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      const r1 = await makeMember(w);
      const r2 = await makeMember(w);
      const target = await makeMember(w);
      const a1 = await prisma.assignment.create({ data: { slotId: s1.id, userId: r1.id, status: 'CONFIRMED' } });
      const a2 = await prisma.assignment.create({ data: { slotId: s2.id, userId: r2.id, status: 'CONFIRMED' } });
      const sw1 = await openSwap(w, a1.id, r1.id, target.id, 'PENDING_MANAGER');
      const sw2 = await openSwap(w, a2.id, r2.id, target.id, 'PENDING_MANAGER');

      const results = await Promise.allSettled([
        approveSwapRequestWithLock({ swapRequestId: sw1.id, reviewerId: w.admin.id, action: 'APPROVE' }),
        approveSwapRequestWithLock({ swapRequestId: sw2.id, reviewerId: w.admin.id, action: 'APPROVE' }),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await activeAssignmentsOf(target.id)).toHaveLength(1);
    });

    it('permutas mútuas cruzadas em paralelo não geram deadlock (locks em ordem determinística)', async () => {
      for (let i = 0; i < 4; i++) {
        await resetDatabase();
        const w = await makeWorld();
        const x1 = await makeSlot(w, 0);
        const x2 = await makeSlot(w, 24);
        const y1 = await makeSlot(w, 48);
        const y2 = await makeSlot(w, 72);
        const a = await makeMember(w);
        const b = await makeMember(w);
        const aX1 = await prisma.assignment.create({ data: { slotId: x1.id, userId: a.id, status: 'CONFIRMED' } });
        const bX2 = await prisma.assignment.create({ data: { slotId: x2.id, userId: b.id, status: 'CONFIRMED' } });
        const bY1 = await prisma.assignment.create({ data: { slotId: y1.id, userId: b.id, status: 'CONFIRMED' } });
        const aY2 = await prisma.assignment.create({ data: { slotId: y2.id, userId: a.id, status: 'CONFIRMED' } });
        // a pede troca com b e b pede troca com a (ordem de requester/target invertida)
        const sw1 = await openSwap(w, aX1.id, a.id, b.id, 'PENDING_MANAGER', bX2.id);
        const sw2 = await openSwap(w, bY1.id, b.id, a.id, 'PENDING_MANAGER', aY2.id);

        const results = await Promise.allSettled([
          approveSwapRequestWithLock({ swapRequestId: sw1.id, reviewerId: w.admin.id, action: 'APPROVE' }),
          approveSwapRequestWithLock({ swapRequestId: sw2.id, reviewerId: w.admin.id, action: 'APPROVE' }),
        ]);
        for (const r of results) {
          if (r.status === 'rejected') {
            expect(String(r.reason?.message ?? r.reason)).not.toMatch(/deadlock/i);
          }
        }
      }
    });
  });

  describe('Substituição automática (helper único)', () => {
    it('duas desmarcações simultâneas não escolhem o mesmo substituto para horários sobrepostos', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0, 2);
      const s2 = await makeSlot(w, 1, 2);
      // Titulares fora do departamento: o único candidato elegível é o substituto.
      const o1 = await createTestUser({ churchId: w.church.id });
      const o2 = await createTestUser({ churchId: w.church.id });
      const sub = await makeMember(w, 'Unico Substituto');
      const a1 = await prisma.assignment.create({ data: { slotId: s1.id, userId: o1.id, status: 'CONFIRMED' } });
      const a2 = await prisma.assignment.create({ data: { slotId: s2.id, userId: o2.id, status: 'CONFIRMED' } });

      const results = await Promise.all([
        declineWithAutoSubstitution({ assignmentId: a1.id, actorId: o1.id, forceAutoSubstitute: true }),
        declineWithAutoSubstitution({ assignmentId: a2.id, actorId: o2.id, forceAutoSubstitute: true }),
      ]);

      expect(results.filter((r) => r.autoSubstituted)).toHaveLength(1);
      expect(await activeAssignmentsOf(sub.id)).toHaveLength(1);
    });

    it('original vira SUBSTITUTED quando há substituto e fica DECLINED quando não há', async () => {
      const w = await makeWorld();
      const s1 = await makeSlot(w, 0);
      const o1 = await makeMember(w);
      const a1 = await prisma.assignment.create({ data: { slotId: s1.id, userId: o1.id, status: 'CONFIRMED' } });

      const semSub = await declineWithAutoSubstitution({
        assignmentId: a1.id,
        actorId: o1.id,
        forceAutoSubstitute: true,
      });
      expect(semSub.autoSubstituted).toBe(false);
      expect((await prisma.assignment.findUnique({ where: { id: a1.id } }))?.status).toBe('DECLINED');

      const w2 = await makeWorld();
      const s2 = await makeSlot(w2, 0);
      const o2 = await makeMember(w2);
      const sub = await makeMember(w2);
      const a2 = await prisma.assignment.create({ data: { slotId: s2.id, userId: o2.id, status: 'CONFIRMED' } });
      const comSub = await declineWithAutoSubstitution({
        assignmentId: a2.id,
        actorId: o2.id,
        forceAutoSubstitute: true,
      });
      expect(comSub.autoSubstituted).toBe(true);
      expect(comSub.newAssignment?.userId).toBe(sub.id);
      expect((await prisma.assignment.findUnique({ where: { id: a2.id } }))?.status).toBe('SUBSTITUTED');
    });

    it('desempata pela menor carga dos últimos 60 dias (statsMap por slot.startsAt, só do departamento)', async () => {
      const w = await makeWorld();
      const target = await makeSlot(w, 0);
      const original = await makeMember(w);
      const carregado = await makeMember(w, 'AAA Carregado'); // id/ordem alfabética não deve decidir
      const folgado = await makeMember(w, 'ZZZ Folgado');
      const orig = await prisma.assignment.create({ data: { slotId: target.id, userId: original.id, status: 'CONFIRMED' } });

      // Histórico: "carregado" serviu 3 vezes nos últimos 60 dias (slot.startsAt no passado recente).
      const past = await prisma.program.create({
        data: { churchId: w.church.id, title: 'Passado', date: new Date(), departments: { create: { departmentId: w.dept.id } } },
      });
      for (let i = 1; i <= 3; i++) {
        const when = new Date(Date.now() - i * 24 * H * 3);
        const slot = await prisma.programSlot.create({
          data: {
            programId: past.id,
            departmentId: w.dept.id,
            title: `Passado ${i}`,
            startsAt: when,
            endsAt: new Date(when.getTime() + H),
          },
        });
        await prisma.assignment.create({ data: { slotId: slot.id, userId: carregado.id, status: 'CONFIRMED' } });
      }

      const r = await declineWithAutoSubstitution({ assignmentId: orig.id, actorId: original.id, forceAutoSubstitute: true });
      expect(r.autoSubstituted).toBe(true);
      expect(r.newAssignment?.userId).toBe(folgado.id);
    });
  });

  describe('Migration de deduplicação (SQL real da migration 20261210000000)', () => {
    const migrationPath = fileURLToPath(
      new URL('../prisma/migrations/20261210000000_assignment_unique_slot_user/migration.sql', import.meta.url)
    );

    async function runMigrationSql() {
      const sql = readFileSync(migrationPath, 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');
      for (const stmt of sql.split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean)) {
        await prisma.$executeRawUnsafe(stmt);
      }
    }

    it('remove duplicatas mantendo a ativa/mais antiga, reaponta vínculos, audita e cria o índice', async () => {
      const w = await makeWorld();
      const slot = await makeSlot(w, 0);
      const outroSlot = await makeSlot(w, 24);
      const u = await makeMember(w);
      const v = await makeMember(w);

      // Simula o banco antigo, sem a constraint, com duplicatas.
      await prisma.$executeRawUnsafe('DROP INDEX "Assignment_slotId_userId_key"');
      try {
        const mk = (id: string, slotId: string, userId: string, status: string, createdAt: string) =>
          prisma.$executeRawUnsafe(
            `INSERT INTO "Assignment" ("id","slotId","userId","status","createdAt") VALUES ($1,$2,$3,$4::"AssignmentStatus",$5::timestamp)`,
            id, slotId, userId, status, createdAt
          );
        // Grupo 1 (slot,u): declinada antiga + CONFIRMED + PENDING: sobrevive a CONFIRMED.
        await mk('a-old-declined', slot.id, u.id, 'DECLINED', '2027-01-01T00:00:00');
        await mk('a-confirmed', slot.id, u.id, 'CONFIRMED', '2027-01-03T00:00:00');
        await mk('a-pending', slot.id, u.id, 'PENDING', '2027-01-02T00:00:00');
        // Grupo 2 (slot,v): duas PENDING: sobrevive a mais antiga.
        await mk('b-newer', slot.id, v.id, 'PENDING', '2027-02-02T00:00:00');
        await mk('b-older', slot.id, v.id, 'PENDING', '2027-02-01T00:00:00');
        // Sem duplicata: não pode ser tocada.
        await mk('c-single', outroSlot.id, u.id, 'PENDING', '2027-01-05T00:00:00');

        await prisma.notificationLog.create({
          data: { assignmentId: 'a-pending', kind: 'D7', channel: 'EMAIL', success: true },
        });
        await prisma.swapRequest.create({
          data: { assignmentId: 'a-pending', requesterId: u.id, targetUserId: v.id, targetAssignmentId: 'b-newer' },
        });
        await prisma.actionToken.create({
          data: {
            userId: u.id,
            purpose: 'CONFIRM_ASSIGNMENT',
            refId: 'a-old-declined',
            tokenHash: 'hash-dedupe-teste',
            expiresAt: new Date('2028-01-01T00:00:00Z'),
          },
        });

        await runMigrationSql();

        const rows = await prisma.assignment.findMany({ orderBy: { id: 'asc' }, select: { id: true } });
        expect(rows.map((r) => r.id)).toEqual(['a-confirmed', 'b-older', 'c-single']);

        expect((await prisma.notificationLog.findFirst())?.assignmentId).toBe('a-confirmed');
        const swap = await prisma.swapRequest.findFirst();
        expect(swap?.assignmentId).toBe('a-confirmed');
        expect(swap?.targetAssignmentId).toBe('b-older');
        expect((await prisma.actionToken.findFirst())?.refId).toBe('a-confirmed');

        const audits = await prisma.auditLog.findMany({ where: { action: 'ASSIGNMENT_DEDUPE_REMOVED' } });
        expect(audits.map((a) => a.targetId).sort()).toEqual(['a-old-declined', 'a-pending', 'b-newer']);
        expect(JSON.stringify(audits[0].meta)).not.toMatch(/declinedReason/);

        // A constraint voltou: nova duplicata é rejeitada pelo banco.
        await expect(
          prisma.assignment.create({ data: { slotId: slot.id, userId: v.id, status: 'PENDING' } })
        ).rejects.toSatisfy((e) => isAssignmentUniqueViolation(e));
      } finally {
        // Garante a constraint para os demais testes mesmo se algo acima falhar no meio.
        await prisma.$executeRawUnsafe(
          'CREATE UNIQUE INDEX IF NOT EXISTS "Assignment_slotId_userId_key" ON "Assignment"("slotId","userId")'
        );
      }
    });
  });
});

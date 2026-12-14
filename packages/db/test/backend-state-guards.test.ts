/**
 * Guardas de estado e de escopo nas transações de escala, contra PostgreSQL real (sem mocks de banco).
 * A2: confirmar/desmarcar/aprovar só mudam o estado por transição condicional.
 * M1: usuário não ACTIVE não age por link nem entra por aprovação em lote.
 * M5: o lote automático checa igreja, vínculo e status do voluntário.
 * M7: remover gestor de departamento exige o papel do ator (fail closed).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prisma } from '../src/client.js';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: vi.fn(), delete: vi.fn(), set: vi.fn() })),
}));

import {
  confirmAssignmentWithAudit,
  declineWithAutoSubstitution,
  consumeConfirmationTokenWithAudit,
  applyAutoScheduleWithLock,
  removeDepartmentMemberWithAudit,
} from '../src/transactions.js';
import { approveScheduleAssignmentsWithAudit } from '../src/transactions/programs.js';
import { generateActionToken } from '@revezo/domain';
import { resetDatabase, createTestChurch, createTestUser, createTestDepartment } from './test-helper.js';

vi.setConfig({ testTimeout: 60_000 });

const H = 60 * 60 * 1000;
const BASE = new Date('2027-03-07T15:00:00Z').getTime();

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
  const slot = await prisma.programSlot.create({
    data: {
      programId: program.id,
      departmentId: dept.id,
      title: 'Slot',
      startsAt: new Date(BASE),
      endsAt: new Date(BASE + H),
      requiredCount: 1,
    },
  });
  const admin = await createTestUser({ churchId: church.id, globalRole: 'ADMIN_MASTER' });
  return { church, dept, program, slot, admin };
}

async function makeMember(
  w: Awaited<ReturnType<typeof makeWorld>>,
  opts: { status?: 'ACTIVE' | 'INACTIVE' | 'PENDING'; role?: 'MEMBER' | 'MANAGER' } = {}
) {
  const user = await createTestUser({ churchId: w.church.id, status: opts.status });
  await prisma.departmentMember.create({
    data: { userId: user.id, departmentId: w.dept.id, role: opts.role ?? 'MEMBER' },
  });
  return user;
}

async function makeAssignment(slotId: string, userId: string, status: 'PENDING_APPROVAL' | 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'SUBSTITUTED') {
  return prisma.assignment.create({ data: { slotId, userId, status } });
}

async function statusOf(id: string) {
  return (await prisma.assignment.findUniqueOrThrow({ where: { id } })).status;
}

describe('Guardas de estado e escopo (banco real)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  describe('A2: confirmAssignmentWithAudit', () => {
    it('confirma PENDING e é idempotente em CONFIRMED', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING');
      await confirmAssignmentWithAudit({ assignmentId: a.id, actorId: u.id });
      expect(await statusOf(a.id)).toBe('CONFIRMED');
      await confirmAssignmentWithAudit({ assignmentId: a.id, actorId: u.id });
      expect(await statusOf(a.id)).toBe('CONFIRMED');
    });

    it.each(['DECLINED', 'SUBSTITUTED', 'PENDING_APPROVAL'] as const)(
      'não ressuscita nem pula aprovação: %s continua inalterada',
      async (status) => {
        const w = await makeWorld();
        const u = await makeMember(w);
        const a = await makeAssignment(w.slot.id, u.id, status);
        await expect(confirmAssignmentWithAudit({ assignmentId: a.id, actorId: u.id })).rejects.toThrow();
        expect(await statusOf(a.id)).toBe(status);
        expect(await prisma.auditLog.count({ where: { action: 'ASSIGNMENT_CONFIRMED' } })).toBe(0);
      }
    );

    it('IDOR: nega, não altera e a auditoria de negação sobrevive ao rollback', async () => {
      const w = await makeWorld();
      const dono = await makeMember(w);
      const intruso = await makeMember(w);
      const a = await makeAssignment(w.slot.id, dono.id, 'PENDING');
      await expect(confirmAssignmentWithAudit({ assignmentId: a.id, actorId: intruso.id })).rejects.toThrow(/negada/);
      expect(await statusOf(a.id)).toBe('PENDING');
      const denied = await prisma.auditLog.findMany({ where: { action: 'ASSIGNMENT_CONFIRM_DENIED' } });
      expect(denied).toHaveLength(1);
      expect(denied[0].actorId).toBe(intruso.id);
      expect(denied[0].result).toBe('DENIED');
    });
  });

  describe('A2: declineWithAutoSubstitution (flag auto_substitution desligada)', () => {
    it('segunda desmarcação da mesma escala falha mesmo sem a flag e não reescreve o estado', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING');
      await declineWithAutoSubstitution({ assignmentId: a.id, actorId: u.id, reason: 'primeiro' });
      await expect(
        declineWithAutoSubstitution({ assignmentId: a.id, actorId: u.id, reason: 'segundo' })
      ).rejects.toThrow(/já foi desmarcada/);
      const row = await prisma.assignment.findUniqueOrThrow({ where: { id: a.id } });
      expect(row.status).toBe('DECLINED');
      expect(row.declinedReason).toBe('primeiro');
      expect(await prisma.auditLog.count({ where: { action: 'ASSIGNMENT_DECLINED', targetId: a.id } })).toBe(1);
    });

    it('escala SUBSTITUTED não volta para DECLINED', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'SUBSTITUTED');
      await expect(declineWithAutoSubstitution({ assignmentId: a.id, actorId: u.id })).rejects.toThrow(
        /já foi desmarcada/
      );
      expect(await statusOf(a.id)).toBe('SUBSTITUTED');
    });

    it('duas desmarcações simultâneas: exatamente uma vence', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'CONFIRMED');
      const results = await Promise.allSettled([
        declineWithAutoSubstitution({ assignmentId: a.id, actorId: u.id }),
        declineWithAutoSubstitution({ assignmentId: a.id, actorId: u.id }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.auditLog.count({ where: { action: 'ASSIGNMENT_DECLINED', targetId: a.id } })).toBe(1);
    });
  });

  describe('A2/M1: approveScheduleAssignmentsWithAudit', () => {
    it('aprova PENDING_APPROVAL de usuário ACTIVE', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING_APPROVAL');
      const r = await approveScheduleAssignmentsWithAudit({ assignmentIds: [a.id], actorId: w.admin.id });
      expect(r.approvedCount).toBe(1);
      expect(await statusOf(a.id)).toBe('PENDING');
    });

    it.each(['INACTIVE', 'PENDING'] as const)('não aprova escala de usuário %s (continua pendente de aprovação)', async (st) => {
      const w = await makeWorld();
      const u = await makeMember(w, { status: st });
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING_APPROVAL');
      await expect(
        approveScheduleAssignmentsWithAudit({ assignmentIds: [a.id], actorId: w.admin.id })
      ).rejects.toThrow(/Nenhuma escala pendente/);
      expect(await statusOf(a.id)).toBe('PENDING_APPROVAL');
    });

    it('em lote, aprova só as de usuários ativos e ignora as demais', async () => {
      const w = await makeWorld();
      const slot2 = await prisma.programSlot.create({
        data: {
          programId: w.program.id,
          departmentId: w.dept.id,
          title: 'Slot 2',
          startsAt: new Date(BASE + 48 * H),
          endsAt: new Date(BASE + 49 * H),
          requiredCount: 1,
        },
      });
      const ativo = await makeMember(w);
      const inativo = await makeMember(w, { status: 'INACTIVE' });
      const a1 = await makeAssignment(w.slot.id, ativo.id, 'PENDING_APPROVAL');
      const a2 = await makeAssignment(slot2.id, inativo.id, 'PENDING_APPROVAL');
      const r = await approveScheduleAssignmentsWithAudit({ assignmentIds: [a1.id, a2.id], actorId: w.admin.id });
      expect(r.approvedCount).toBe(1);
      expect(await statusOf(a1.id)).toBe('PENDING');
      expect(await statusOf(a2.id)).toBe('PENDING_APPROVAL');
    });

    it('aprovações simultâneas da mesma escala: aprova e audita uma única vez', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING_APPROVAL');
      await Promise.allSettled([
        approveScheduleAssignmentsWithAudit({ assignmentIds: [a.id], actorId: w.admin.id }),
        approveScheduleAssignmentsWithAudit({ assignmentIds: [a.id], actorId: w.admin.id }),
      ]);
      expect(await statusOf(a.id)).toBe('PENDING');
      expect(await prisma.auditLog.count({ where: { action: 'SCHEDULE_ASSIGNMENT_APPROVED', targetId: a.id } })).toBe(1);
    });
  });

  describe('M1: consumeConfirmationTokenWithAudit', () => {
    async function tokenFor(userId: string, assignmentId: string) {
      const { rawToken, tokenHash } = generateActionToken();
      await prisma.actionToken.create({
        data: {
          userId,
          purpose: 'CONFIRM_ASSIGNMENT',
          refId: assignmentId,
          tokenHash,
          expiresAt: new Date(Date.now() + 24 * H),
        },
      });
      return { rawToken, tokenHash };
    }

    it('usuário ACTIVE confirma por link', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING');
      const { rawToken } = await tokenFor(u.id, a.id);
      await consumeConfirmationTokenWithAudit({ rawToken, action: 'CONFIRM' });
      expect(await statusOf(a.id)).toBe('CONFIRMED');
    });

    it.each(['INACTIVE', 'PENDING'] as const)('usuário %s não confirma nem desmarca por link e o token não é consumido', async (st) => {
      const w = await makeWorld();
      const u = await makeMember(w, { status: st });
      const a = await makeAssignment(w.slot.id, u.id, 'PENDING');
      const { rawToken, tokenHash } = await tokenFor(u.id, a.id);
      await expect(consumeConfirmationTokenWithAudit({ rawToken, action: 'CONFIRM' })).rejects.toThrow();
      await expect(consumeConfirmationTokenWithAudit({ rawToken, action: 'DECLINE' })).rejects.toThrow();
      expect(await statusOf(a.id)).toBe('PENDING');
      const tk = await prisma.actionToken.findUniqueOrThrow({ where: { tokenHash } });
      expect(tk.usedAt).toBeNull();
      expect(await prisma.auditLog.count({ where: { action: 'CONFIRMATION_TOKEN_CONSUME_FAILED', actorId: u.id } })).toBe(2);
    });
  });

  describe('M5: applyAutoScheduleWithLock', () => {
    async function aplicar(w: Awaited<ReturnType<typeof makeWorld>>, userId: string) {
      await applyAutoScheduleWithLock({
        programId: w.program.id,
        assignments: [{ slotId: w.slot.id, userId }],
        actorId: w.admin.id,
      });
      return prisma.assignment.count({ where: { slotId: w.slot.id, userId } });
    }

    it('escala voluntário ativo, da igreja e vinculado ao departamento', async () => {
      const w = await makeWorld();
      const u = await makeMember(w);
      expect(await aplicar(w, u.id)).toBe(1);
    });

    it('ignora voluntário de outra igreja', async () => {
      const w = await makeWorld();
      const outra = await createTestChurch();
      const u = await createTestUser({ churchId: outra.id });
      await prisma.departmentMember.create({ data: { userId: u.id, departmentId: w.dept.id, role: 'MEMBER' } });
      expect(await aplicar(w, u.id)).toBe(0);
    });

    it('ignora voluntário sem vínculo com o departamento do slot', async () => {
      const w = await makeWorld();
      const u = await createTestUser({ churchId: w.church.id });
      expect(await aplicar(w, u.id)).toBe(0);
    });

    it('ignora voluntário inativo e userId inexistente', async () => {
      const w = await makeWorld();
      const inativo = await makeMember(w, { status: 'INACTIVE' });
      expect(await aplicar(w, inativo.id)).toBe(0);
      await expect(aplicar(w, 'inexistente-id')).resolves.toBe(0);
    });
  });

  describe('M7: removeDepartmentMemberWithAudit exige actorRole', () => {
    it('sem actorRole (chamador JS) falha fechado e não remove o gestor', async () => {
      const w = await makeWorld();
      const gestor = await makeMember(w, { role: 'MANAGER' });
      await expect(
        removeDepartmentMemberWithAudit({ departmentId: w.dept.id, userId: gestor.id, actorId: w.admin.id } as never)
      ).rejects.toThrow(/actorRole/);
      expect(await prisma.departmentMember.count({ where: { userId: gestor.id } })).toBe(1);
    });

    it('USER não remove gestor; ELDER remove', async () => {
      const w = await makeWorld();
      const gestor = await makeMember(w, { role: 'MANAGER' });
      await expect(
        removeDepartmentMemberWithAudit({
          departmentId: w.dept.id,
          userId: gestor.id,
          actorId: w.admin.id,
          actorRole: 'USER',
        })
      ).rejects.toThrow(/negada/);
      expect(await prisma.departmentMember.count({ where: { userId: gestor.id } })).toBe(1);
      await removeDepartmentMemberWithAudit({
        departmentId: w.dept.id,
        userId: gestor.id,
        actorId: w.admin.id,
        actorRole: 'ELDER',
      });
      expect(await prisma.departmentMember.count({ where: { userId: gestor.id } })).toBe(0);
    });
  });
});

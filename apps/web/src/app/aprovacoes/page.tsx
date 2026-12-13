import React from 'react';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { redirect } from 'next/navigation';
import {
  AprovacoesClient,
  PendingUser,
  DepartmentWithFunctions,
  PendingScheduleAssignment,
  ActiveVolunteerOption,
  PendingSwapApproval,
} from './AprovacoesClient';
import { maskEmail, maskPhoneNumber } from '@revezo/domain';
import { contactForViewer } from '@/lib/pii-view';
import {
  APPROVAL_TABS,
  buildPendingRegistrationWhere,
  buildPendingScheduleWhere,
  getApprovalCounts,
  getApprovalPermissions,
  getPendingSwapsForApprover,
  hasAnyApproval,
  managedDepartmentIds,
  pickApprovalTab,
} from '@/lib/approvals';

export default async function AprovacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string | string[] }>;
}) {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [userContext, churchContext, params] = await Promise.all([
    getCurrentUserContext(),
    getActiveChurchContext(),
    searchParams,
  ]);
  const activeChurchId = churchContext.activeChurch?.id ?? churchContext.church?.id;

  // A visibilidade de cada aba é decidida aqui, no servidor; aba sem permissão nem é enviada ao cliente.
  const perms = getApprovalPermissions(userContext, activeChurchId);
  if (!userContext || !hasAnyApproval(perms)) {
    redirect('/');
  }

  const isMasterOrElder =
    userContext.globalRole === 'ADMIN_MASTER' ||
    userContext.globalRole === 'PASTOR' ||
    userContext.globalRole === 'ELDER';
  const managedDeptIds = managedDepartmentIds(userContext);

  // Contadores de todas as abas permitidas (3 consultas leves); a lista completa só da aba ativa.
  const counts = await getApprovalCounts(userContext, activeChurchId, perms);
  const requested = Array.isArray(params.aba) ? params.aba[0] : params.aba;
  const activeTab = pickApprovalTab(requested, perms, counts);
  if (!activeTab) {
    redirect('/');
  }

  let serializedPending: PendingUser[] | undefined;
  let serializedDepartments: DepartmentWithFunctions[] | undefined;
  let serializedPendingSchedules: PendingScheduleAssignment[] | undefined;
  let serializedActiveVolunteers: ActiveVolunteerOption[] | undefined;
  let serializedSwaps: PendingSwapApproval[] | undefined;

  if (activeTab === 'cadastros') {
    const deptWhere = isMasterOrElder
      ? (activeChurchId ? { OR: [{ churchId: activeChurchId }, { churchId: null }] } : undefined)
      : { id: { in: managedDeptIds } };

    const [pending, departments] = await Promise.all([
      prisma.user.findMany({
        where: buildPendingRegistrationWhere(userContext, activeChurchId),
        orderBy: { createdAt: 'asc' },
      }),
      prisma.department.findMany({
        where: deptWhere,
        include: { functions: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    serializedPending = pending.map((u) => ({
      id: u.id,
      name: u.name,
      email: isMasterOrElder ? u.email : maskEmail(u.email),
      phonePrimary:
        isMasterOrElder ? u.phonePrimary : u.phonePrimary ? maskPhoneNumber(u.phonePrimary) : null,
      whatsapp:
        isMasterOrElder ? u.whatsapp : u.whatsapp ? maskPhoneNumber(u.whatsapp) : null,
      birthDate: isMasterOrElder && u.birthDate ? u.birthDate.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    }));
    serializedDepartments = departments.map((d) => ({
      id: d.id,
      name: d.name,
      functions: d.functions.map((f) => ({ id: f.id, name: f.name })),
    }));
  }

  if (activeTab === 'escalas') {
    const [pendingAssignments, activeVolunteers] = await Promise.all([
      prisma.assignment.findMany({
        where: buildPendingScheduleWhere(userContext, activeChurchId),
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phonePrimary: true,
            },
          },
          slot: {
            include: {
              program: { select: { id: true, title: true, date: true } },
              department: { select: { id: true, name: true } },
              function: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { slot: { startsAt: 'asc' } },
      }),
      prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          ...(activeChurchId ? { churchId: activeChurchId } : {}),
        },
        select: {
          id: true,
          name: true,
          memberships: { select: { departmentId: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    serializedPendingSchedules = pendingAssignments.map((a) => ({
      id: a.id,
      status: a.status,
      createdAt: a.createdAt.toISOString(),
      userId: a.userId,
      userName: a.user.name,
      userEmail: contactForViewer(a.user, isMasterOrElder).email,
      userPhone: contactForViewer(a.user, isMasterOrElder).phone,
      slotId: a.slot.id,
      slotTitle: a.slot.title,
      startsAt: a.slot.startsAt.toISOString(),
      endsAt: a.slot.endsAt.toISOString(),
      departmentId: a.slot.department.id,
      departmentName: a.slot.department.name,
      functionId: a.slot.function?.id || null,
      functionName: a.slot.function?.name || null,
      programId: a.slot.program.id,
      programTitle: a.slot.program.title,
      programDate: a.slot.program.date.toISOString(),
    }));
    serializedActiveVolunteers = activeVolunteers.map((v) => ({
      id: v.id,
      name: v.name,
      departmentIds: v.memberships.map((m) => m.departmentId),
    }));
  }

  if (activeTab === 'trocas') {
    const swaps = await getPendingSwapsForApprover(userContext, activeChurchId);
    serializedSwaps = swaps.map((item) => ({
      id: item.id,
      requesterId: item.requesterId,
      requesterName: item.requester?.name ?? null,
      targetUserId: item.targetUserId,
      targetUserName: item.targetUser?.name ?? null,
      reason: item.reason,
      updatedAt: item.updatedAt.toISOString(),
      programTitle: item.assignment.slot.program.title,
      departmentName: item.assignment.slot.department.name,
      functionName: item.assignment.slot.function?.name || item.assignment.slot.title,
      startsAt: item.assignment.slot.startsAt.toISOString(),
    }));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Central de Aprovações</h1>
        <p className="meta-text mt-1">
          Aprove novos cadastros, escalas preliminares e pedidos de troca dentro do seu escopo.
        </p>
      </div>

      <AprovacoesClient
        currentUserId={session.userId}
        visibleTabs={APPROVAL_TABS.filter((t) => perms[t])}
        counts={{ cadastros: counts.cadastros, escalas: counts.escalas, trocas: counts.trocas }}
        activeTab={activeTab}
        pendingUsers={serializedPending}
        departments={serializedDepartments}
        pendingSchedules={serializedPendingSchedules}
        activeVolunteers={serializedActiveVolunteers}
        pendingSwaps={serializedSwaps}
      />
    </div>
  );
}

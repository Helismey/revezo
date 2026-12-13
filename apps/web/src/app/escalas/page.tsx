import React from 'react';
import { prisma } from '@revezo/db';
import { can, detectVolunteerOverload } from '@revezo/domain';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { redirect } from 'next/navigation';
import { EscalasClient, SerializedProgram, AvailableVolunteer } from './EscalasClient';

export default async function EscalasPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [userContext, { activeChurch }] = await Promise.all([
    getCurrentUserContext(),
    getActiveChurchContext(),
  ]);

  const isAdmin = userContext?.globalRole === 'ADMIN_MASTER';
  const isPastor = userContext?.globalRole === 'PASTOR';
  const isElder = userContext?.globalRole === 'ELDER';
  const canViewAllInChurch = isAdmin || isPastor || isElder;
  const activeChurchId = activeChurch?.id;

  // Falha fechado: fora o ADMIN_MASTER (global), sem igreja ativa não há escopo para filtrar.
  if (!isAdmin && !activeChurchId) {
    redirect('/');
  }

  const managedDeptIds = (userContext?.departmentMemberships ?? [])
    .filter((m) => m.role === 'MANAGER')
    .map((m) => m.departmentId);

  // Guard de página no servidor (mesmo modelo de /slots-abertos). Gestor não tem a permissão em
  // nível global: ela vale por departamento, dentro da igreja ativa.
  const allowed = canViewAllInChurch
    ? can(userContext, 'assignment:create', { churchId: activeChurchId })
    : managedDeptIds.some((departmentId) =>
        can(userContext, 'assignment:create', { departmentId, churchId: activeChurchId }),
      );
  if (!allowed) {
    redirect('/');
  }

  // Gestor só enxerga os departamentos que gerencia (nunca lista vazia: o guard acima garante ao menos um).
  const scopedDeptIds = canViewAllInChurch ? undefined : managedDeptIds;
  const deptFilter = scopedDeptIds ? { departmentId: { in: scopedDeptIds } } : undefined;

  // Busca em paralelo programas com seus slots/escalas e voluntários ativos, já restritos ao escopo
  const [programs, activeUsers] = await Promise.all([
    prisma.program.findMany({
      where: {
        ...(activeChurchId ? { churchId: activeChurchId } : {}),
        ...(deptFilter ? { slots: { some: deptFilter } } : {}),
      },
      include: {
        slots: {
          ...(deptFilter ? { where: deptFilter } : {}),
          include: {
            department: {
              select: { id: true, name: true },
            },
            function: {
              select: { id: true, name: true },
            },
            assignments: {
              where: {
                status: { notIn: ['DECLINED', 'SUBSTITUTED'] },
              },
              include: {
                user: {
                  select: { id: true, name: true },
                },
              },
            },
          },
          orderBy: {
            startsAt: 'asc',
          },
        },
      },
      orderBy: {
        date: 'asc',
      },
    }),
    prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        ...(activeChurchId ? { churchId: activeChurchId } : {}),
        ...(scopedDeptIds ? { memberships: { some: { departmentId: { in: scopedDeptIds } } } } : {}),
      },
      select: {
        id: true,
        name: true,
        memberships: {
          ...(deptFilter ? { where: deptFilter } : {}),
          select: {
            departmentId: true,
            functions: {
              select: { functionId: true },
            },
          },
        },
        availabilities: {
          select: {
            kind: true,
            weekday: true,
            from: true,
            to: true,
          },
        },
        assignments: {
          where: {
            status: { in: ['CONFIRMED', 'PENDING'] },
          },
          select: {
            id: true,
            status: true,
            slot: {
              select: { startsAt: true, endsAt: true },
            },
          },
        },
      },
    }),
  ]);

  const serializedPrograms: SerializedProgram[] = programs.map((p) => ({
    id: p.id,
    title: p.title,
    date: p.date.toISOString(),
    slots: p.slots.map((s) => ({
      id: s.id,
      title: s.title,
      departmentId: s.departmentId,
      departmentName: s.department.name,
      functionId: s.functionId,
      functionName: s.function?.name,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      requiredCount: s.requiredCount,
      assignments: s.assignments.map((a) => ({
        id: a.id,
        userId: a.userId,
        userName: a.user.name,
        status: a.status,
      })),
    })),
  }));

  const serializedVolunteers: AvailableVolunteer[] = activeUsers.map((u) => {
    const overload = detectVolunteerOverload(
      u.assignments.map((a) => ({
        id: a.id,
        startsAt: a.slot.startsAt,
        endsAt: a.slot.endsAt,
        status: a.status,
      }))
    );

    return {
      id: u.id,
      name: u.name,
      departmentIds: u.memberships.map((m) => m.departmentId),
      functionIds: u.memberships.flatMap((m) => m.functions.map((f) => f.functionId)),
      availabilities: u.availabilities.map((av) => ({
        kind: av.kind,
        weekday: av.weekday,
        from: av.from?.toISOString() || null,
        to: av.to?.toISOString() || null,
      })),
      isOverloaded: overload.isOverloaded,
      consecutiveWeekendsCount: overload.consecutiveWeekends,
      assignmentsIn30Days: overload.assignmentsIn30Days,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Montagem de Escalas</h1>
          <p className="meta-text mt-1">
            Atribua os voluntários respeitando o limite de 2 por dia e sem conflitos de horário.
          </p>
        </div>
      </div>

      {serializedPrograms.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="meta-text">
            Nenhum programa ainda. Crie o primeiro para montar a escala.
          </p>
        </div>
      ) : (
        <EscalasClient
          programs={serializedPrograms}
          volunteers={serializedVolunteers}
          isManagerOrAdmin
          canManageAll={canViewAllInChurch}
          managedDepartmentIds={managedDeptIds}
        />
      )}
    </div>
  );
}

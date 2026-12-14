import React from 'react';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { redirect } from 'next/navigation';
import { ProgramasClient, ProgramListItem, DepartmentOption } from './ProgramasClient';
import { can, ROLE_HIERARCHY_LEVEL } from '@revezo/domain';
import { ordenarProgramasProximosPrimeiro } from '@/lib/ordenacao-agenda';

export default async function ProgramasPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [userContext, churchContext] = await Promise.all([
    getCurrentUserContext(),
    getActiveChurchContext(),
  ]);
  const activeChurchId = churchContext.church?.id;

  const canManage = can(userContext, 'program:create', {
    churchId: activeChurchId,
  });

  // Quem pode montar escala: admin, pastor e ancião na igreja ativa; gestor só nos departamentos que gerencia.
  const canBuildScheduleAnywhere =
    can(userContext, 'assignment:create', { churchId: activeChurchId }) ||
    (userContext?.departmentMemberships ?? []).some(
      (m) =>
        m.role === 'MANAGER' &&
        can(userContext, 'assignment:create', { departmentId: m.departmentId, churchId: activeChurchId }),
    );

  // Filtro por congregação ativa
  const churchFilter = activeChurchId
    ? { OR: [{ churchId: activeChurchId }, { churchId: null }] }
    : {};

  // Busca programas e departamentos da congregação ativa em paralelo
  const [programs, departments] = await Promise.all([
    prisma.program.findMany({
      where: churchFilter,
      include: {
        departments: {
          include: { department: true },
        },
        // ⚡ Bolt Optimization: Use Prisma's _count to offload aggregation to the DB
        // instead of fetching full relation arrays just to count the length in JS.
        _count: {
          select: { slots: true },
        },
        // Departamentos com partes no programa: decidem quem pode montar a escala (por departamento).
        slots: {
          distinct: ['departmentId'],
          select: { departmentId: true },
        },
      },
      orderBy: {
        date: 'asc',
      },
    }),
    prisma.department.findMany({
      where: churchFilter,
      include: {
        functions: true,
      },
      orderBy: {
        name: 'asc',
      },
    }),
  ]);

  const userHierarchy = userContext ? ROLE_HIERARCHY_LEVEL[userContext.globalRole] : 1;

  // Próximos compromissos primeiro; os já realizados vêm depois (mais recente antes).
  const serializedPrograms: ProgramListItem[] = ordenarProgramasProximosPrimeiro(programs).map((p) => {
    const creatorHierarchy = p.createdByRole ? ROLE_HIERARCHY_LEVEL[p.createdByRole] : 1;
    const isCreatedBySuperior = creatorHierarchy > userHierarchy;

    return {
      id: p.id,
      title: p.title,
      date: p.date.toISOString(),
      departments: p.departments.map((d) => ({
        id: d.department.id,
        name: d.department.name,
      })),
      slotsCount: p._count.slots,
      canBuildSchedule:
        p._count.slots > 0 &&
        // /escalas só lista programas da igreja ativa (programas sem igreja não aparecem lá)
        (!activeChurchId || p.churchId === activeChurchId) &&
        (can(userContext, 'assignment:create', { churchId: activeChurchId }) ||
          can(userContext, 'assignment:create', {
            departmentIds: p.slots.map((s) => s.departmentId),
            churchId: activeChurchId,
          })),
      createdByRole: p.createdByRole,
      isCreatedBySuperior,
    };
  });

  const departmentOptions: DepartmentOption[] = departments.map((d) => ({
    id: d.id,
    name: d.name,
    functions: d.functions.map((f) => ({ id: f.id, name: f.name })),
  }));

  return (
    <ProgramasClient
      programs={serializedPrograms}
      departments={departmentOptions}
      canManage={canManage}
      canBuildSchedule={canBuildScheduleAnywhere}
      activeChurchId={activeChurchId}
      churchName={churchContext.church?.name}
    />
  );
}

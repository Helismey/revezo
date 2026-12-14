import { prisma } from '@revezo/db';
import { buildReceivedSwapWhere } from '@/lib/trocas-recebidas';
import type { SwapItem } from './TrocasClient';

const slotInclude = {
  slot: {
    include: {
      program: true,
      department: true,
      function: true,
    },
  },
} as const;

function serializeSwap(item: any): SwapItem {
  return {
    ...item,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    assignment: {
      slot: {
        program: { title: item.assignment.slot.program.title },
        department: { name: item.assignment.slot.department.name },
        function: item.assignment.slot.function ? { name: item.assignment.slot.function.name } : null,
        title: item.assignment.slot.title,
        startsAt: item.assignment.slot.startsAt.toISOString(),
        endsAt: item.assignment.slot.endsAt.toISOString(),
      },
    },
  };
}

/** Escalas futuras do usuário que ainda podem ser trocadas (a escala já iniciada fica de fora). */
export function findMyFutureAssignments(userId: string) {
  return prisma.assignment.findMany({
    where: {
      userId,
      status: { in: ['PENDING', 'CONFIRMED'] },
      slot: { startsAt: { gte: new Date() } },
    },
    include: slotInclude,
    orderBy: { slot: { startsAt: 'asc' } },
  });
}

/**
 * Dados da aba Trocas de /minha-escala. Só é chamada quando a aba está ativa: colegas elegíveis
 * (`potentialTargets`) e as duas listas de trocas são as consultas pesadas.
 */
export async function loadTrocasTabData(options: {
  userId: string;
  departmentIds: string[];
  activeChurchId?: string | null;
  myFutureAssignments: Awaited<ReturnType<typeof findMyFutureAssignments>>;
}) {
  const { userId, departmentIds, activeChurchId, myFutureAssignments } = options;

  const [potentialTargets, solicitadas, recebidas] = await Promise.all([
    prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        id: { not: userId },
        ...(activeChurchId ? { churchId: activeChurchId } : {}),
        memberships: { some: { departmentId: { in: departmentIds } } },
      },
      select: {
        id: true,
        name: true,
        photoUrl: true,
        memberships: {
          select: {
            departmentId: true,
            functions: { select: { functionId: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.swapRequest.findMany({
      where: { requesterId: userId },
      include: {
        assignment: { include: slotInclude },
        targetUser: { select: { id: true, name: true, photoUrl: true } },
        reviewedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.swapRequest.findMany({
      where: buildReceivedSwapWhere(userId, departmentIds),
      include: {
        requester: { select: { id: true, name: true, photoUrl: true } },
        assignment: { include: slotInclude },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return {
    myFutureAssignments: myFutureAssignments.map((a) => ({
      id: a.id,
      programTitle: a.slot.program.title,
      departmentId: a.slot.departmentId,
      departmentName: a.slot.department.name,
      functionId: a.slot.functionId,
      functionName: a.slot.function?.name || a.slot.title,
      startsAt: a.slot.startsAt.toISOString(),
      endsAt: a.slot.endsAt.toISOString(),
    })),
    potentialTargets,
    initialSwaps: {
      solicitadas: solicitadas.map(serializeSwap),
      recebidas: recebidas.map(serializeSwap),
    },
  };
}

import { NextResponse } from 'next/server';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { getPendingSwapsForApprover } from '@/lib/approvals';

export async function GET() {
  try {
    const [session, userContext] = await Promise.all([
      getSession(),
      getCurrentUserContext(),
    ]);

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const userId = session.userId;
    const { activeChurch } = await getActiveChurchContext();

    // Departamentos aos quais o usuário pertence
    const myDeptIds = userContext.departmentMemberships.map((m) => m.departmentId);

    // Executa todas as 3 consultas de listagem de trocas em paralelo
    const [solicitadas, recebidas, paraAprovacao] = await Promise.all([
      prisma.swapRequest.findMany({
        where: { requesterId: userId },
        include: {
          assignment: {
            include: {
              slot: {
                include: {
                  program: true,
                  department: true,
                  function: true,
                },
              },
            },
          },
          targetUser: {
            select: { id: true, name: true, photoUrl: true },
          },
          reviewedBy: {
            select: { id: true, name: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.swapRequest.findMany({
        where: {
          status: 'PENDING_TARGET',
          requesterId: { not: userId },
          OR: [
            { targetUserId: userId },
            {
              targetUserId: null,
              assignment: {
                slot: {
                  departmentId: { in: myDeptIds },
                },
              },
            },
          ],
        },
        include: {
          requester: {
            select: { id: true, name: true, photoUrl: true },
          },
          assignment: {
            include: {
              slot: {
                include: {
                  program: true,
                  department: true,
                  function: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      // Mesmo escopo da aba Trocas de /aprovacoes (igreja ativa, departamentos do gestor, ancião/pastor por igreja)
      getPendingSwapsForApprover(userContext, activeChurch?.id),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        solicitadas,
        recebidas,
        paraAprovacao,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao listar pedidos de troca';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

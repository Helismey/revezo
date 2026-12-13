import { prisma } from '@revezo/db';

/**
 * Trocas recebidas: pedidos de colegas aguardando a resposta do usuário, indicados a ele ou abertos
 * para a equipe dos departamentos dele. Fonte única do escopo, usada pela aba Trocas de
 * /minha-escala, por `GET /api/trocas` e pelo selo do menu "Minha escala".
 */
export function buildReceivedSwapWhere(userId: string, departmentIds: string[]) {
  return {
    status: 'PENDING_TARGET' as const,
    requesterId: { not: userId },
    OR: [
      { targetUserId: userId },
      {
        targetUserId: null,
        assignment: { slot: { departmentId: { in: departmentIds } } },
      },
    ],
  };
}

export function countReceivedSwaps(userId: string, departmentIds: string[]): Promise<number> {
  return prisma.swapRequest.count({ where: buildReceivedSwapWhere(userId, departmentIds) });
}

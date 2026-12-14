import { prisma } from '@revezo/db';

/**
 * Escalas futuras do usuário que ainda aguardam a confirmação dele (status PENDING, parte que não
 * começou). Fonte única do número: selo do menu "Minha escala" (layout) e abas de /minha-escala,
 * para os dois nunca divergirem (escalas passadas não confirmadas não contam).
 */
export function buildNaoConfirmadasFuturasWhere(userId: string, agora: Date = new Date()) {
  return {
    userId,
    status: 'PENDING' as const,
    slot: { startsAt: { gte: agora } },
  };
}

export function countNaoConfirmadasFuturas(userId: string, agora: Date = new Date()): Promise<number> {
  return prisma.assignment.count({ where: buildNaoConfirmadasFuturasWhere(userId, agora) });
}

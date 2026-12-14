import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ prisma: { assignment: { count: vi.fn().mockResolvedValue(3) } } }));
vi.mock('@revezo/db', () => ({ prisma: h.prisma }));

import { buildNaoConfirmadasFuturasWhere, countNaoConfirmadasFuturas } from '../src/lib/minha-escala-pendencias';

describe('minha-escala-pendencias: selo e abas usam o mesmo número', () => {
  it('conta só PENDING de partes futuras do próprio usuário', async () => {
    const agora = new Date('2026-12-13T12:00:00Z');
    expect(buildNaoConfirmadasFuturasWhere('u1', agora)).toEqual({
      userId: 'u1',
      status: 'PENDING',
      slot: { startsAt: { gte: agora } },
    });
    await expect(countNaoConfirmadasFuturas('u1', agora)).resolves.toBe(3);
    expect(h.prisma.assignment.count).toHaveBeenCalledWith({
      where: { userId: 'u1', status: 'PENDING', slot: { startsAt: { gte: agora } } },
    });
  });
});

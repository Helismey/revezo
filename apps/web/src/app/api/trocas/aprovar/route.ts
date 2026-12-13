import { NextResponse } from 'next/server';
import { reviewSwapRequestSchema } from '@revezo/contracts';
import { approveSwapRequestWithLock } from '@revezo/db';
import { getSession, getCurrentUserContext } from '@/lib/auth-service';
import { notifySwapApproved } from '@/services/notifications/swap-and-sub-notifications';
import { notifySwapRejectedByManager } from '@/services/notifications/swap-event-notifications';
import { runAfterResponse } from '@/services/notifications/event-notifications';

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = reviewSwapRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    const result = await approveSwapRequestWithLock({
      swapRequestId: parsed.data.swapRequestId,
      reviewerId: session.userId,
      action: parsed.data.action,
      notes: parsed.data.notes,
      ip: clientIp,
    });

    runAfterResponse('revisão de troca', () =>
      parsed.data.action === 'APPROVE'
        ? notifySwapApproved({ swapRequestId: parsed.data.swapRequestId })
        : notifySwapRejectedByManager({ swapRequestId: parsed.data.swapRequestId })
    );

    return NextResponse.json({ success: true, data: result });
  } catch (err: unknown) {
    // Negação de autorização (já auditada na camada de banco): 403 sem revelar a existência do pedido.
    if (err instanceof Error && (err as { code?: string }).code === 'FORBIDDEN') {
      return NextResponse.json({ success: false, error: 'Acesso negado' }, { status: 403 });
    }
    const msg = err instanceof Error ? err.message : 'Erro ao revisar pedido de troca';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}

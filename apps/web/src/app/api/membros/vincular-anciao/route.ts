import { NextResponse } from 'next/server';
import { assignElderSchema } from '@revezo/contracts';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext } from '@/lib/auth-service';
import { can, ROLE_HIERARCHY_LEVEL } from '@revezo/domain';
import type { GlobalRole } from '@revezo/domain';

class TargetChangedError extends Error {}

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = assignElderSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { userId, churchId } = parsed.data;

    // Apenas ADMIN_MASTER ou PASTOR podem vincular anciãos
    const allowed = can(userContext, 'church:elder:assign', { churchId });
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Apenas a liderança pastoral ou administradores gerais podem vincular anciãos' },
        { status: 403 }
      );
    }

    // Verifica existência da congregação
    const church = await prisma.church.findUnique({
      where: { id: churchId },
    });

    if (!church || !church.active) {
      return NextResponse.json(
        { success: false, error: 'Congregação não encontrada ou inativa' },
        { status: 404 }
      );
    }

    // Busca usuário alvo
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: 'Voluntário não encontrado' },
        { status: 404 }
      );
    }

    // Alvo precisa ser conta ACTIVE de nível inferior a Ancião (ou já Ancião): não rebaixa nem
    // move Pastor/Admin e não reativa contas pendentes/rejeitadas/inativas (S10).
    if (targetUser.status !== 'ACTIVE') {
      return NextResponse.json(
        { success: false, error: 'Apenas voluntários com conta ativa podem ser vinculados como ancião' },
        { status: 409 }
      );
    }
    if (ROLE_HIERARCHY_LEVEL[targetUser.globalRole as GlobalRole] > ROLE_HIERARCHY_LEVEL.ELDER) {
      return NextResponse.json(
        { success: false, error: 'Este usuário já possui um papel superior ao de ancião' },
        { status: 403 }
      );
    }

    // Atualiza papel e congregação única do ancião
    const updated = await prisma.$transaction(async (tx) => {
      // Condicional: o alvo não pode ter mudado de status/papel entre a leitura e a escrita
      const changed = await tx.user.updateMany({
        where: { id: userId, status: 'ACTIVE', globalRole: { in: ['USER', 'ELDER'] } },
        data: {
          globalRole: 'ELDER',
          churchId,
          appointedById: userContext.id,
        },
      });
      if (changed.count !== 1) {
        throw new TargetChangedError();
      }
      const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });

      await tx.auditLog.create({
        data: {
          actorId: userContext.id,
          churchId,
          action: 'ELDER_APPOINTED',
          targetType: 'User',
          targetId: userId,
          result: 'SUCCESS',
          meta: {
            appointedName: targetUser.name,
            appointedEmail: targetUser.email,
            churchName: church.name,
          },
        },
      });

      return u;
    });

    return NextResponse.json({
      success: true,
      message: `${updated.name} agora é Ancião responsável pela congregação ${church.name}.`,
    });
  } catch (error) {
    if (error instanceof TargetChangedError) {
      return NextResponse.json(
        { success: false, error: 'O usuário foi alterado por outra pessoa. Atualize a página e tente novamente.' },
        { status: 409 }
      );
    }
    console.error('Erro ao vincular ancião:', error);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao vincular ancião' },
      { status: 500 }
    );
  }
}

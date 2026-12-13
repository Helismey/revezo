import { NextResponse } from 'next/server';
import { approveMemberSchema } from '@revezo/contracts';
import { prisma } from '@revezo/db';
import { getSession, getCurrentUserContext } from '@/lib/auth-service';
import { can } from '@revezo/domain';
import { notifyRegistrationApproved } from '@/services/notifications/swap-and-sub-notifications';

class NotPendingError extends Error {}

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = approveMemberSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const [targetUser, dept] = await Promise.all([
      prisma.user.findUnique({ where: { id: parsed.data.userId } }),
      prisma.department.findUnique({ where: { id: parsed.data.departmentId } }),
    ]);

    if (!targetUser) {
      return NextResponse.json({ success: false, error: 'Usuário não encontrado' }, { status: 404 });
    }

    if (!dept) {
      return NextResponse.json({ success: false, error: 'Departamento não encontrado' }, { status: 404 });
    }

    const targetChurchId = targetUser.churchId || dept.churchId || undefined;

    const allowed = can(userContext, 'registration:approve', {
      churchId: targetChurchId,
      departmentId: parsed.data.departmentId,
    });

    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Você não tem permissão para aprovar cadastros nesta congregação ou departamento' },
        { status: 403 }
      );
    }

    // Só cadastros pendentes entram neste fluxo: reaprovar não reativa conta rejeitada/inativa
    // nem mexe em quem já está ativo (S9).
    if (targetUser.status !== 'PENDING') {
      return NextResponse.json(
        { success: false, error: 'Este cadastro não está pendente de aprovação' },
        { status: 409 }
      );
    }

    if (targetUser.churchId && dept.churchId && targetUser.churchId !== dept.churchId) {
      return NextResponse.json(
        { success: false, error: 'O departamento pertence a outra congregação' },
        { status: 400 }
      );
    }

    // Funções precisam existir e pertencer ao departamento escolhido
    const functionIds = Array.from(new Set(parsed.data.functionIds));
    if (functionIds.length > 0) {
      const validFunctions = await prisma.departmentFunction.findMany({
        where: { id: { in: functionIds }, departmentId: parsed.data.departmentId },
        select: { id: true },
      });
      if (validFunctions.length !== functionIds.length) {
        return NextResponse.json(
          { success: false, error: 'Uma ou mais funções não pertencem ao departamento selecionado' },
          { status: 400 }
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      // 1. Ativa a conta somente se continuar PENDING (condicional: evita corrida entre aprovadores)
      const activated = await tx.user.updateMany({
        where: { id: parsed.data.userId, status: 'PENDING' },
        data: {
          status: 'ACTIVE',
          ...(targetChurchId && !targetUser.churchId ? { churchId: targetChurchId } : {}),
        },
      });
      if (activated.count !== 1) {
        throw new NotPendingError();
      }

      // 2. Cria vínculo de membro com o departamento
      const member = await tx.departmentMember.upsert({
        where: {
          userId_departmentId: {
            userId: parsed.data.userId,
            departmentId: parsed.data.departmentId,
          },
        },
        update: {}, // nunca rebaixa um vínculo existente (ex.: gestor)
        create: {
          userId: parsed.data.userId,
          departmentId: parsed.data.departmentId,
          role: 'MEMBER',
        },
      });

      // 3. Vincula as funções selecionadas
      for (const funcId of functionIds) {
        await tx.memberFunction.upsert({
          where: {
            memberId_functionId: {
              memberId: member.id,
              functionId: funcId,
            },
          },
          update: {},
          create: {
            memberId: member.id,
            functionId: funcId,
          },
        });
      }

      // 4. Trilha de auditoria
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          churchId: targetChurchId || null,
          action: 'REGISTRATION_APPROVED',
          targetType: 'User',
          targetId: parsed.data.userId,
          result: 'SUCCESS',
          meta: { departmentId: parsed.data.departmentId, churchId: targetChurchId || null },
        },
      });
    });

    // 5. Notifica o voluntário de que seu acesso foi liberado (assíncrono)
    notifyRegistrationApproved({
      userId: parsed.data.userId,
      departmentId: parsed.data.departmentId,
      churchId: targetChurchId || null,
    }).catch((notifErr) => {
      console.warn('Aviso: falha ao despachar notificação de aprovação:', notifErr);
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    if (err instanceof NotPendingError) {
      return NextResponse.json(
        { success: false, error: 'Este cadastro não está pendente de aprovação' },
        { status: 409 }
      );
    }
    console.error('Erro ao aprovar cadastro:', err);
    return NextResponse.json(
      { success: false, error: 'Ocorreu um erro ao aprovar o cadastro.' },
      { status: 500 }
    );
  }
}

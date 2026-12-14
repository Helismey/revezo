import { NextResponse } from 'next/server';
import { adminCreateMemberSchema, adminUpdateMemberSchema } from '@revezo/contracts';
import { createMemberWithAudit, adminUpdateMemberWithAudit, prisma } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import {
  can,
  canChangeDepartmentRole,
  canEditManagerAccountFields,
  canManageUserByHierarchy,
  canRemoveDepartmentMember,
} from '@revezo/domain';
import { runAfterResponse, notifyMemberInvite } from '@/services/notifications/event-notifications';
import { functionsBelongToDepartment, MSG_FUNCOES_FORA_DO_DEPARTAMENTO } from '@/lib/function-scope';
import { notifyDepartmentUnlinkOutcome } from '@/services/notifications/unlink-notifications';

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const churchContext = await getActiveChurchContext();
    const activeChurchId = churchContext?.activeChurch?.id || userContext.churchId;

    const body = await request.json();
    const parsed = adminCreateMemberSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { departmentId } = parsed.data;

    const allowed = can(userContext, 'member:create', {
      churchId: activeChurchId || undefined,
      departmentId: departmentId || undefined,
    });

    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Você não tem permissão para cadastrar voluntários neste departamento/congregação' },
        { status: 403 }
      );
    }

    if (departmentId && !(await functionsBelongToDepartment(departmentId, parsed.data.functionIds))) {
      return NextResponse.json({ success: false, error: MSG_FUNCOES_FORA_DO_DEPARTAMENTO }, { status: 400 });
    }

    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    const user = await createMemberWithAudit({
      ...parsed.data,
      churchId: activeChurchId,
      actorId: session.userId,
      ip: clientIp,
    });

    // Senha aleatória oculta: convite com link de definição de senha (fluxo de reset), só se ACTIVE
    if (user.status === 'ACTIVE') {
      runAfterResponse('convite de membro', () => notifyMemberInvite({ email: user.email }));
    }

    return NextResponse.json({
      success: true,
      memberId: user.id,
      name: user.name,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao cadastrar voluntário';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = adminUpdateMemberSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const { userId, globalRole } = parsed.data;

    // Busca o voluntário alvo para verificar congregação e departamentos
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          select: { departmentId: true, role: true },
        },
      },
    });

    if (!targetUser) {
      return NextResponse.json({ success: false, error: 'Voluntário não encontrado' }, { status: 404 });
    }

    // S6: hierarquia sobre o alvo. Ancião e gestor só alteram voluntários; Pastor até o próprio nível;
    // ninguém abaixo de ADMIN_MASTER altera uma conta de nível superior (nome, e-mail, status ou departamentos).
    if (!canManageUserByHierarchy(userContext.globalRole, targetUser.globalRole, targetUser.id === userContext.id)) {
      return NextResponse.json(
        { success: false, error: 'Você não tem permissão para alterar uma conta de nível igual ou superior ao seu' },
        { status: 403 }
      );
    }

    // Gestor (USER) não altera e-mail, status nem papel global de outro gestor de departamento.
    const touchesSensitiveFields =
      (parsed.data.email !== undefined && parsed.data.email.trim().toLowerCase() !== targetUser.email.toLowerCase()) ||
      (parsed.data.status !== undefined && parsed.data.status !== targetUser.status) ||
      (globalRole !== undefined && globalRole !== targetUser.globalRole);
    if (
      touchesSensitiveFields &&
      !canEditManagerAccountFields(userContext.globalRole, {
        targetIsDepartmentManager: targetUser.memberships.some((m) => m.role === 'MANAGER'),
        isSelf: targetUser.id === userContext.id,
      })
    ) {
      return NextResponse.json(
        { success: false, error: 'Somente Ancião, Pastor ou Administrador podem alterar e-mail, situação ou cargo de um gestor' },
        { status: 403 }
      );
    }

    const targetDeptIds = targetUser.memberships.map((m) => m.departmentId);

    // Validação de Permissão RBAC
    const allowed = can(userContext, 'profile:update:other', {
      targetUserId: targetUser.id,
      churchId: targetUser.churchId || undefined,
      departmentIds: targetDeptIds,
      newRole: globalRole,
      createdByRole: targetUser.globalRole,
    });

    if (!allowed) {
      if (userContext.globalRole === 'ELDER' && globalRole) {
        return NextResponse.json(
          { success: false, error: 'Acesso negado: Anciãos só podem atribuir cargos para os níveis abaixo do seu' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { success: false, error: 'Você não tem permissão para alterar este voluntário ou seu papel' },
        { status: 403 }
      );
    }

    // Regra eclesiástica: Pastor não promove para ADMIN_MASTER
    if (userContext.globalRole === 'PASTOR' && globalRole === 'ADMIN_MASTER') {
      return NextResponse.json(
        { success: false, error: 'Acesso negado: Pastores não podem promover para Administrador Master' },
        { status: 403 }
      );
    }

    // S6: cada departamento de departmentUpdates é validado (existência, igreja do alvo, can() por
    // departamento) e o papel MANAGER só muda com manager:assign (mesma regra de S5).
    if (parsed.data.departmentUpdates && parsed.data.departmentUpdates.length > 0) {
      const updates = parsed.data.departmentUpdates;
      const deptIds = Array.from(new Set(updates.map((u) => u.departmentId)));
      const departments = await prisma.department.findMany({
        where: { id: { in: deptIds } },
        select: { id: true, churchId: true },
      });
      const deptById = new Map(departments.map((d) => [d.id, d]));

      for (const update of updates) {
        const dept = deptById.get(update.departmentId);
        if (!dept) {
          return NextResponse.json({ success: false, error: 'Departamento não encontrado' }, { status: 400 });
        }
        if (dept.churchId && targetUser.churchId && dept.churchId !== targetUser.churchId) {
          return NextResponse.json(
            { success: false, error: 'O departamento pertence a outra congregação' },
            { status: 403 }
          );
        }

        if (update.action === 'REMOVE') {
          const removedRole = targetUser.memberships.find((m) => m.departmentId === dept.id)?.role ?? null;
          if (
            !canRemoveDepartmentMember(userContext, {
              departmentId: dept.id,
              churchId: dept.churchId || undefined,
              currentRole: removedRole,
            })
          ) {
            return NextResponse.json(
              {
                success: false,
                error: removedRole === 'MANAGER'
                  ? 'Somente Ancião, Pastor ou Administrador podem remover um gestor de departamento'
                  : 'Você não tem permissão para gerenciar a equipe de um dos departamentos informados',
              },
              { status: 403 }
            );
          }
          continue;
        }

        if (!(await functionsBelongToDepartment(dept.id, update.functionIds))) {
          return NextResponse.json({ success: false, error: MSG_FUNCOES_FORA_DO_DEPARTAMENTO }, { status: 400 });
        }

        const action = update.action === 'ADD' ? 'department:member:add' : 'department:member:update';
        if (!can(userContext, action, { departmentId: dept.id, churchId: dept.churchId || undefined })) {
          return NextResponse.json(
            { success: false, error: 'Você não tem permissão para gerenciar a equipe de um dos departamentos informados' },
            { status: 403 }
          );
        }

        {
          const currentRole = targetUser.memberships.find((m) => m.departmentId === dept.id)?.role ?? null;
          // Vínculo novo sem papel informado nasce como MEMBER; vínculo existente sem papel não muda.
          const newRole = update.role ?? (currentRole === null && update.action === 'ADD' ? 'MEMBER' : undefined);
          if (
            !canChangeDepartmentRole(userContext, {
              departmentId: dept.id,
              churchId: dept.churchId || undefined,
              currentRole,
              newRole,
            })
          ) {
            return NextResponse.json(
              {
                success: false,
                error: 'Somente Ancião, Pastor ou Administrador podem nomear, alterar ou rebaixar gestores de departamento',
              },
              { status: 403 }
            );
          }
        }
      }
    }

    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    const result = await adminUpdateMemberWithAudit({
      userId,
      actorId: userContext.id,
      actorRole: userContext.globalRole,
      actorChurchId: userContext.churchId,
      name: parsed.data.name,
      email: parsed.data.email,
      phonePrimary: parsed.data.phonePrimary,
      whatsapp: parsed.data.whatsapp,
      status: parsed.data.status,
      globalRole: parsed.data.globalRole,
      isMinor: parsed.data.isMinor,
      guardianName: parsed.data.guardianName,
      guardianPhone: parsed.data.guardianPhone,
      birthDate: parsed.data.birthDate,
      notes: parsed.data.notes,
      departmentUpdates: parsed.data.departmentUpdates,
      ip: clientIp,
    });

    // Desvinculação por este caminho também avisa quem ficou sem escala (mesmo aviso de /api/departamentos/membros)
    if (result.reprocessedAssignmentsCount > 0) {
      const removedFrom = (parsed.data.departmentUpdates ?? [])
        .filter(
          (u) => u.action === 'REMOVE' && targetUser.memberships.some((m) => m.departmentId === u.departmentId)
        )
        .map((u) => u.departmentId);
      for (const departmentId of new Set(removedFrom)) {
        runAfterResponse('desvinculação de membro', () =>
          notifyDepartmentUnlinkOutcome({ userId, departmentId, actorId: session.userId })
        );
      }
    }

    return NextResponse.json({
      success: true,
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        globalRole: result.user.globalRole,
        status: result.user.status,
      },
      reprocessedAssignmentsCount: result.reprocessedAssignmentsCount,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar dados do voluntário';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}

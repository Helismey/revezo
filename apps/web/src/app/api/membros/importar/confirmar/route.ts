import { NextResponse } from 'next/server';
import { confirmImportMembersSchema, MAX_IMPORT_FILE_SIZE_BYTES } from '@revezo/contracts';
import { batchImportMembersWithAudit } from '@revezo/db';
import { getSession, getCurrentUserContext, getActiveChurchContext } from '@/lib/auth-service';
import { can, HybridRateLimiter } from '@revezo/domain';
import { runAfterResponse, notifyMemberInvite } from '@/services/notifications/event-notifications';

// Rate limit da confirmação: 10 importações por hora por usuário (Regra 12)
const importConfirmRateLimiter = new HybridRateLimiter({
  prefix: 'import-confirm',
  maxAttempts: 10,
  windowMs: 60 * 60 * 1000,
  blockDurationMs: 60 * 60 * 1000,
});

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const userContext = await getCurrentUserContext();

    if (!session || !userContext) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const churchContext = await getActiveChurchContext();
    const activeChurchId = churchContext?.activeChurch?.id || userContext.churchId;

    if (!can(userContext, 'member:import', { churchId: activeChurchId || undefined })) {
      return NextResponse.json(
        { success: false, error: 'Apenas administradores, pastores e anciãos autorizados podem importar membros por planilha' },
        { status: 403 }
      );
    }

    const rateLimit = await importConfirmRateLimiter.recordAttempt(session.userId);
    if (rateLimit.blocked) {
      return NextResponse.json(
        { success: false, error: 'Limite de importações por hora excedido. Tente novamente mais tarde.' },
        { status: 429 }
      );
    }

    // Limite de tamanho do corpo (mesmo teto do arquivo da prévia); falha fechada
    const tooLarge = NextResponse.json(
      { success: false, error: 'O corpo da requisição não pode exceder 5 MB' },
      { status: 413 }
    );
    const declaredLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMPORT_FILE_SIZE_BYTES) {
      return tooLarge;
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_IMPORT_FILE_SIZE_BYTES) {
      return tooLarge;
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ success: false, error: 'Corpo da requisição inválido' }, { status: 400 });
    }
    const parsed = confirmImportMembersSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Dados inválidos' },
        { status: 400 }
      );
    }

    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    const result = await batchImportMembersWithAudit({
      rows: parsed.data.rows,
      defaultStatus: parsed.data.defaultStatus,
      updateExisting: parsed.data.updateExisting,
      churchId: activeChurchId,
      actorId: session.userId,
      ip: clientIp,
    });

    const { createdEmails = [], ...publicResult } = result;
    if (parsed.data.defaultStatus !== 'PENDING' && createdEmails.length > 0) {
      runAfterResponse('convites da importação', async () => {
        for (const email of createdEmails) await notifyMemberInvite({ email });
      });
    }

    return NextResponse.json({
      success: true,
      ...publicResult,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao confirmar importação de membros';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}

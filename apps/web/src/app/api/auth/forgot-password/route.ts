import { NextResponse } from 'next/server';
import { passwordResetRequestSchema } from '@revezo/contracts';
import { requestPasswordResetToken } from '@revezo/db';
import { passwordResetRateLimiter } from '@/lib/auth-service';
import { runAfterResponse, notifyPasswordReset } from '@/services/notifications/event-notifications';

const UNIFORM_MESSAGE =
  'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.';

/** Tempo mínimo de resposta: iguala (aproximadamente) o caminho "conta existe" ao "conta inexistente". */
const MIN_RESPONSE_MS = 400;

async function padToMinimum(startedAt: number): Promise<void> {
  const remaining = MIN_RESPONSE_MS - (Date.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || undefined;

    // Rate limiting estrito por IP para evitar spam/DDoS
    const rateLimit = await passwordResetRateLimiter.recordAttempt(clientIp);
    if (rateLimit.blocked) {
      return NextResponse.json(
        {
          success: false,
          error: 'Muitas solicitações de recuperação em pouco tempo. Aguarde alguns minutos antes de tentar novamente.',
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = passwordResetRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'E-mail inválido.',
        },
        { status: 400 }
      );
    }

    // Cota por e-mail (além da por IP): impede inundar a caixa de uma pessoa com links vindos de
    // vários IPs e revogar o token válido dela. Acima do limite, nada é gerado nem enviado e a
    // resposta continua idêntica (sem revelar que a cota foi atingida nem se a conta existe).
    const emailKey = `email:${parsed.data.email.toLowerCase().trim()}`;
    const emailLimit = await passwordResetRateLimiter.recordAttempt(emailKey);
    if (emailLimit.blocked) {
      await padToMinimum(startedAt);
      return NextResponse.json({ success: true, message: UNIFORM_MESSAGE });
    }

    const result = await requestPasswordResetToken({
      email: parsed.data.email,
      ip: clientIp,
      userAgent,
    });

    // O link vai por e-mail (dispatcher) fora do caminho da resposta, para a latência não revelar
    // se a conta existe. O token nunca é devolvido na resposta HTTP nem escrito em log.
    if (result.rawToken) {
      const rawToken = result.rawToken;
      runAfterResponse('redefinição de senha', () =>
        notifyPasswordReset({ email: parsed.data.email, rawToken })
      );
    }

    // Regra 10 e Anti-enumeração: Resposta estritamente idêntica para o cliente
    await padToMinimum(startedAt);
    return NextResponse.json({ success: true, message: UNIFORM_MESSAGE });
  } catch (err: unknown) {
    console.error('Erro na solicitação de redefinição de senha:', err);
    return NextResponse.json(
      {
        success: false,
        error: 'Ocorreu um erro ao processar sua solicitação. Tente novamente mais tarde.',
      },
      { status: 500 }
    );
  }
}

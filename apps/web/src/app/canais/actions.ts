'use server';

import { headers } from 'next/headers';
import { can } from '@revezo/domain';
import { getSession, getCurrentUserContext } from '@/lib/auth-service';
import { POST as runRemindersRoutine } from '@/app/api/cron/reminders/route';

export interface RunRemindersResult {
  success: boolean;
  error?: string;
  processed?: number;
  successCount?: number;
  failureCount?: number;
}

/**
 * "Executar agora" da tela de canais (S14). Ação de servidor restrita a quem tem
 * `system:technical:manage` (ADMIN_MASTER). Dispara a mesma rotina do cron internamente,
 * com o CRON_SECRET lido apenas no servidor: o segredo nunca chega ao navegador e nenhum
 * endpoint novo é criado.
 */
export async function runRemindersNowAction(): Promise<RunRemindersResult> {
  const session = await getSession();
  const userContext = session ? await getCurrentUserContext() : null;
  if (!session || !userContext) {
    return { success: false, error: 'Não autorizado' };
  }
  if (!can(userContext, 'system:technical:manage')) {
    return { success: false, error: 'Você não tem permissão para executar esta rotina.' };
  }

  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    console.error('[canais] segredo do agendador não configurado no servidor.');
    return { success: false, error: 'A rotina de lembretes não está configurada no servidor. Contate o administrador técnico.' };
  }

  let host = 'localhost:3000';
  try {
    host = (await headers()).get('host') || host;
  } catch {
    // headers() pode não estar disponível fora de uma requisição
  }
  const protocol = host.includes('localhost') ? 'http' : 'https';

  try {
    const res = await runRemindersRoutine(
      new Request(`${protocol}://${host}/api/cron/reminders`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cronSecret}`, host },
      })
    );
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'Erro ao executar rotina de lembretes.' };
    }
    return {
      success: true,
      processed: data.processed,
      successCount: data.successCount,
      failureCount: data.failureCount,
    };
  } catch {
    return { success: false, error: 'Erro ao acionar rotina de lembretes.' };
  }
}

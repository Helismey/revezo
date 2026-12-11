import { maskEmail, maskPhoneNumber } from '@revezo/domain';

/**
 * Prepara e-mail e telefone para serem enviados ao cliente (props de Client Component / JSON).
 * A máscara precisa acontecer no servidor: máscara só visual vaza no payload RSC (SEC-05).
 */
export function contactForViewer(
  user: { email: string; phonePrimary?: string | null },
  canSeeFull: boolean
): { email: string; phone: string | null } {
  if (canSeeFull) {
    return { email: user.email, phone: user.phonePrimary ?? null };
  }
  return {
    email: maskEmail(user.email),
    phone: user.phonePrimary ? maskPhoneNumber(user.phonePrimary) : null,
  };
}

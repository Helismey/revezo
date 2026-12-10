/**
 * Resolução centralizada da chave de criptografia de campos sensíveis
 * (endereço, observações, contato de emergência, dados de menores).
 *
 * Regra (Q-18/M-04): em produção a ausência ou invalidez de FIELD_ENCRYPTION_KEY
 * FALHA FECHADO — nunca se grava em texto claro nem se troca por AUTH_SECRET.
 * Fora de produção o comportamento continua utilizável (texto claro explícito
 * ou o fallback informado pelo chamador).
 */

export interface FieldKeyEnv {
  NODE_ENV?: string;
  FIELD_ENCRYPTION_KEY?: string;
  AUTH_SECRET?: string;
}

export interface FieldKeyOptions {
  env?: FieldKeyEnv;
  /** Usado somente fora de produção quando a chave não está definida. */
  nonProductionFallback?: string | null;
}

const HEX_64 = /^[0-9a-fA-F]{64}$/;
const MIN_KEY_BYTES = 32;

/** Formato aceito por aes.ts: 64 caracteres hex (32 bytes) ou texto com ao menos 32 bytes. */
export function isValidFieldEncryptionKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.trim().length === 0) return false;
  return HEX_64.test(key) || Buffer.byteLength(key, 'utf-8') >= MIN_KEY_BYTES;
}

function currentEnv(options?: FieldKeyOptions): FieldKeyEnv {
  return options?.env ?? (process.env as FieldKeyEnv);
}

function configuredKey(env: FieldKeyEnv): string | null {
  const raw = env.FIELD_ENCRYPTION_KEY;
  if (raw === undefined || raw.trim() === '') return null;
  if (!isValidFieldEncryptionKey(raw)) {
    throw new Error(
      'Configuração inválida: FIELD_ENCRYPTION_KEY deve ter 64 caracteres hexadecimais (ou ao menos 32 caracteres).'
    );
  }
  return raw;
}

function missingKeyError(): Error {
  return new Error(
    'Configuração crítica ausente: FIELD_ENCRYPTION_KEY é obrigatória em produção para proteger campos sensíveis.'
  );
}

/**
 * Chave para GRAVAR campos sensíveis. Em produção lança erro se ausente/inválida.
 * Fora de produção devolve a chave, o fallback informado ou null (texto claro explícito).
 */
export function getFieldEncryptionKey(options?: FieldKeyOptions): string | null {
  const env = currentEnv(options);
  const key = configuredKey(env);
  if (key) return key;
  if (env.NODE_ENV === 'production') throw missingKeyError();
  return options?.nonProductionFallback ?? null;
}

/**
 * Chaves para LER/decifrar, em ordem de tentativa: a principal e, só para dados
 * legados já gravados, AUTH_SECRET (usado antes pelo autocadastro e pela exportação).
 * Em produção lança erro se a chave principal estiver ausente/inválida.
 */
export function getFieldDecryptionKeys(options?: FieldKeyOptions): string[] {
  const env = currentEnv(options);
  const keys: string[] = [];
  const key = configuredKey(env);
  if (key) keys.push(key);
  else if (env.NODE_ENV === 'production') throw missingKeyError();
  const legacy = env.AUTH_SECRET;
  if (legacy && legacy.trim() !== '' && !keys.includes(legacy)) keys.push(legacy);
  return keys;
}

/**
 * Re-cifragem de campos sensíveis do usuário (Q-18/M-04, RS-06).
 *
 * Antes da exigência de FIELD_ENCRYPTION_KEY em produção, campos como observações,
 * telefone de responsável, endereço e contato de emergência podiam estar:
 *  - em texto claro (sem chave configurada), ou
 *  - cifrados com uma chave legada (AUTH_SECRET ou SESSION_SECRET).
 *
 * Esta função pura decide, por campo, o que fazer. Não acessa banco nem variáveis de
 * ambiente e nunca devolve valores em claro além do necessário para gerar o novo payload.
 */
import { decryptField, encryptField, isEncryptedPayload } from './aes.js';

export type ReencryptFieldName = 'address' | 'emergencyContact' | 'notes' | 'guardianPhone';

export type ReencryptStatus =
  /** Campo vazio: nada a fazer. */
  | 'EMPTY'
  /** Já cifrado com a chave atual: nada a fazer. */
  | 'CURRENT'
  /** Cifrado com chave legada: será re-cifrado com a chave atual. */
  | 'REENCRYPT'
  /** Estava em texto claro: será cifrado com a chave atual. */
  | 'ENCRYPT_PLAIN'
  /** Nenhuma chave informada decifra o payload: NÃO é alterado. */
  | 'UNDECRYPTABLE';

export interface ReencryptKeys {
  /** Chave atual (FIELD_ENCRYPTION_KEY). */
  current: string;
  /** Chaves legadas tentadas só para decifrar (AUTH_SECRET, SESSION_SECRET, chave anterior). */
  legacy: readonly string[];
}

export interface UserSensitiveFields {
  address: unknown;
  emergencyContact: unknown;
  notes: string | null;
  guardianPhone: string | null;
}

export interface ReencryptResult {
  /** Somente os campos que precisam ser gravados. */
  update: Partial<UserSensitiveFields>;
  status: Record<ReencryptFieldName, ReencryptStatus>;
}

type Source = 'current' | 'legacy';

function decryptWith(payload: string, keys: ReencryptKeys): { plain: string; source: Source } | null {
  const candidates: Array<[string, Source]> = [
    [keys.current, 'current'],
    ...keys.legacy.filter((k) => !!k && k !== keys.current).map((k): [string, Source] => [k, 'legacy']),
  ];
  for (const [key, source] of candidates) {
    try {
      return { plain: decryptField(payload, key), source };
    } catch {
      // tenta a próxima chave
    }
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function reencryptString(
  value: string | null,
  keys: ReencryptKeys
): { status: ReencryptStatus; next?: string } {
  if (value === null || value === undefined || value.trim() === '') return { status: 'EMPTY' };
  // `isEncryptedPayload` é um type guard (`value is string`): no ramo negativo o TypeScript
  // estreita para `never`. Por isso o valor aparado é calculado antes do guard.
  const trimmed = value.trim();
  const text = value;
  if (!isEncryptedPayload(text)) {
    return { status: 'ENCRYPT_PLAIN', next: encryptField(trimmed, keys.current) };
  }
  const result = decryptWith(text, keys);
  if (!result) return { status: 'UNDECRYPTABLE' };
  if (result.source === 'current') return { status: 'CURRENT' };
  return { status: 'REENCRYPT', next: encryptField(result.plain, keys.current) };
}

function reencryptAddress(
  value: unknown,
  keys: ReencryptKeys
): { status: ReencryptStatus; next?: Record<string, unknown> } {
  if (!isPlainObject(value) || Object.keys(value).length === 0) return { status: 'EMPTY' };

  const { encryptedPayload, ...extras } = value;
  const hasExtras = Object.keys(extras).length > 0;

  if (isEncryptedPayload(encryptedPayload)) {
    const result = decryptWith(encryptedPayload, keys);
    if (!result) return { status: 'UNDECRYPTABLE' };
    if (result.source === 'current' && !hasExtras) return { status: 'CURRENT' };
    let parsed: Record<string, unknown> = {};
    try {
      const json = JSON.parse(result.plain);
      if (isPlainObject(json)) parsed = json;
    } catch {
      return { status: 'UNDECRYPTABLE' };
    }
    // Campos soltos ao lado do payload (texto claro) entram no novo payload cifrado.
    const merged = { ...extras, ...parsed };
    return {
      status: result.source === 'current' ? 'ENCRYPT_PLAIN' : 'REENCRYPT',
      next: { encryptedPayload: encryptField(JSON.stringify(merged), keys.current) },
    };
  }

  if (!hasExtras) return { status: 'EMPTY' };
  return {
    status: 'ENCRYPT_PLAIN',
    next: { encryptedPayload: encryptField(JSON.stringify(extras), keys.current) },
  };
}

function reencryptEmergencyContact(
  value: unknown,
  keys: ReencryptKeys
): { status: ReencryptStatus; next?: Record<string, unknown> } {
  if (!isPlainObject(value)) return { status: 'EMPTY' };

  const { phone, phoneEnc, ...rest } = value;
  const rawPhone = typeof phone === 'string' ? phone.trim() : '';
  const hasEnc = isEncryptedPayload(phoneEnc);

  if (!hasEnc && !rawPhone) return { status: 'EMPTY' };

  let phonePlain: string | null = null;
  let status: ReencryptStatus = 'CURRENT';

  if (hasEnc) {
    const result = decryptWith(phoneEnc, keys);
    if (!result) return { status: 'UNDECRYPTABLE' };
    phonePlain = result.plain;
    if (result.source === 'legacy') status = 'REENCRYPT';
  }

  if (rawPhone) {
    // Formato legado: telefone em `phone`, em claro ou já cifrado.
    if (isEncryptedPayload(rawPhone)) {
      const result = decryptWith(rawPhone, keys);
      if (!result) return { status: 'UNDECRYPTABLE' };
      phonePlain = phonePlain ?? result.plain;
      status = result.source === 'legacy' ? 'REENCRYPT' : 'ENCRYPT_PLAIN';
    } else {
      phonePlain = phonePlain ?? rawPhone;
      status = 'ENCRYPT_PLAIN';
    }
  }

  if (status === 'CURRENT' || phonePlain === null) return { status };
  return { status, next: { ...rest, phoneEnc: encryptField(phonePlain, keys.current) } };
}

/**
 * Calcula, sem efeitos colaterais, as gravações necessárias para deixar os campos sensíveis
 * de um usuário cifrados somente com a chave atual. Campos indecifráveis são preservados.
 */
export function planUserFieldReencryption(
  fields: UserSensitiveFields,
  keys: ReencryptKeys
): ReencryptResult {
  const update: Partial<UserSensitiveFields> = {};

  const address = reencryptAddress(fields.address, keys);
  if (address.next) update.address = address.next;

  const emergency = reencryptEmergencyContact(fields.emergencyContact, keys);
  if (emergency.next) update.emergencyContact = emergency.next;

  const notes = reencryptString(fields.notes, keys);
  if (notes.next !== undefined) update.notes = notes.next;

  const guardianPhone = reencryptString(fields.guardianPhone, keys);
  if (guardianPhone.next !== undefined) update.guardianPhone = guardianPhone.next;

  return {
    update,
    status: {
      address: address.status,
      emergencyContact: emergency.status,
      notes: notes.status,
      guardianPhone: guardianPhone.status,
    },
  };
}

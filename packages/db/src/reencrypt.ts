import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import {
  planUserFieldReencryption,
  type ReencryptFieldName,
  type ReencryptKeys,
  type ReencryptStatus,
} from '@revezo/domain';
import { acquireUserLock } from './transactions/helpers.js';

export type ReencryptSummary = Record<ReencryptFieldName, Record<ReencryptStatus, number>>;

export interface ReencryptReport {
  apply: boolean;
  usersScanned: number;
  /** Usuários cujo registro foi (ou seria) gravado. */
  usersChanged: number;
  summary: ReencryptSummary;
  /** Somente IDs: nunca valores. Campos indecifráveis NÃO são alterados. */
  undecryptable: Array<{ userId: string; fields: ReencryptFieldName[] }>;
}

const FIELDS: ReencryptFieldName[] = ['address', 'emergencyContact', 'notes', 'guardianPhone'];
const STATUSES: ReencryptStatus[] = ['EMPTY', 'CURRENT', 'REENCRYPT', 'ENCRYPT_PLAIN', 'UNDECRYPTABLE'];

function emptySummary(): ReencryptSummary {
  const summary = {} as ReencryptSummary;
  for (const f of FIELDS) {
    summary[f] = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<ReencryptStatus, number>;
  }
  return summary;
}

export interface ReencryptOptions {
  keys: ReencryptKeys;
  /** false (padrão) = simulação: lê e classifica, mas não grava nada. */
  apply?: boolean;
  batchSize?: number;
  /** Restringe os usuários percorridos (rodada pontual ou testes). */
  where?: Prisma.UserWhereInput;
  onProgress?: (scanned: number) => void;
}

/**
 * Percorre os usuários em lotes e re-cifra os campos sensíveis com a chave atual.
 * Idempotente: uma segunda execução não altera nada. Cada usuário é tratado em uma
 * transação própria, com trava por usuário e releitura dentro da transação, para não
 * sobrescrever uma edição concorrente do perfil.
 */
export async function reencryptSensitiveFields(
  client: PrismaClient,
  options: ReencryptOptions
): Promise<ReencryptReport> {
  const apply = options.apply === true;
  const batchSize = options.batchSize ?? 200;
  const report: ReencryptReport = {
    apply,
    usersScanned: 0,
    usersChanged: 0,
    summary: emptySummary(),
    undecryptable: [],
  };

  let cursor: string | undefined;
  for (;;) {
    const batch = await client.user.findMany({
      select: { id: true },
      ...(options.where ? { where: options.where } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (batch.length === 0) break;

    for (const { id } of batch) {
      await client.$transaction(async (tx) => {
        await acquireUserLock(tx, id);
        const row = await tx.user.findUnique({
          where: { id },
          select: { address: true, emergencyContact: true, notes: true, guardianPhone: true },
        });
        if (!row) return;

        const plan = planUserFieldReencryption(row, options.keys);
        report.usersScanned += 1;
        const bad: ReencryptFieldName[] = [];
        for (const f of FIELDS) {
          report.summary[f][plan.status[f]] += 1;
          if (plan.status[f] === 'UNDECRYPTABLE') bad.push(f);
        }
        if (bad.length > 0) report.undecryptable.push({ userId: id, fields: bad });

        if (Object.keys(plan.update).length === 0) return;
        report.usersChanged += 1;
        if (!apply) return;

        await tx.user.update({
          where: { id },
          data: {
            ...(plan.update.address !== undefined ? { address: plan.update.address as object } : {}),
            ...(plan.update.emergencyContact !== undefined
              ? { emergencyContact: plan.update.emergencyContact as object }
              : {}),
            ...(plan.update.notes !== undefined ? { notes: plan.update.notes } : {}),
            ...(plan.update.guardianPhone !== undefined ? { guardianPhone: plan.update.guardianPhone } : {}),
          },
        });
      });
    }

    cursor = batch[batch.length - 1]!.id;
    options.onProgress?.(report.usersScanned);
  }

  return report;
}

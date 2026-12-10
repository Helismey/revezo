/**
 * Re-cifra campos sensíveis de usuários (endereço, contato de emergência, observações e
 * telefone de responsável) com FIELD_ENCRYPTION_KEY.
 *
 * Uso (a partir da raiz do repositório):
 *   pnpm --filter @revezo/db reencrypt:fields            # simulação (não grava)
 *   pnpm --filter @revezo/db reencrypt:fields -- --apply # grava
 *
 * Variáveis de ambiente:
 *   DATABASE_URL                       banco alvo
 *   FIELD_ENCRYPTION_KEY               chave atual (obrigatória; 64 hex ou >= 32 caracteres)
 *   AUTH_SECRET, SESSION_SECRET        tentadas só para decifrar dados legados
 *   FIELD_ENCRYPTION_LEGACY_KEYS       chaves extras separadas por vírgula (ex.: chave anterior)
 *
 * A saída traz apenas contagens e IDs de usuário; nenhum valor de campo é impresso.
 */
import { isValidFieldEncryptionKey } from '@revezo/domain';
import { prisma } from '../client.js';
import { reencryptSensitiveFields } from '../reencrypt.js';
import { recordAudit } from '../audit.js';

async function main() {
  const apply = process.argv.includes('--apply');
  const current = process.env.FIELD_ENCRYPTION_KEY;
  if (!isValidFieldEncryptionKey(current)) {
    console.error('FIELD_ENCRYPTION_KEY ausente ou inválida (64 hex ou ao menos 32 caracteres). Nada foi feito.');
    process.exit(1);
  }

  const legacy = [
    process.env.AUTH_SECRET,
    process.env.SESSION_SECRET,
    ...(process.env.FIELD_ENCRYPTION_LEGACY_KEYS ?? '').split(','),
  ]
    .map((k) => (k ?? '').trim())
    .filter((k) => k !== '' && k !== current);

  console.log(
    apply
      ? 'MODO APLICAR: os campos serão gravados.'
      : 'MODO SIMULAÇÃO: nada será gravado. Use --apply para gravar.'
  );
  console.log(`Chaves legadas consideradas: ${legacy.length}`);

  const report = await reencryptSensitiveFields(prisma, {
    keys: { current, legacy },
    apply,
    onProgress: (n) => {
      if (n % 1000 === 0) console.log(`  ${n} usuários verificados...`);
    },
  });

  if (apply) {
    // Somente contagens: nenhum valor de campo nem chave entra na auditoria.
    await recordAudit(prisma, {
      action: 'FIELD_REENCRYPTION',
      targetType: 'User',
      result: report.undecryptable.length > 0 ? 'FAILED' : 'SUCCESS',
      meta: {
        usersScanned: report.usersScanned,
        usersChanged: report.usersChanged,
        undecryptableUsers: report.undecryptable.length,
        summary: report.summary,
      },
    });
  }

  console.log(`\nUsuários verificados: ${report.usersScanned}`);
  console.log(`Usuários ${apply ? 'alterados' : 'a alterar'}: ${report.usersChanged}`);
  console.table(report.summary);

  if (report.undecryptable.length > 0) {
    console.error(
      `\nATENÇÃO: ${report.undecryptable.length} usuário(s) com campo que nenhuma chave decifra (não alterados):`
    );
    for (const u of report.undecryptable) console.error(`  ${u.userId}: ${u.fields.join(', ')}`);
    console.error('Informe a chave anterior em FIELD_ENCRYPTION_LEGACY_KEYS e rode de novo.');
    process.exitCode = 2;
  }
}

main()
  .catch((err) => {
    console.error('Falha na re-cifragem:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

# FIELD_ENCRYPTION_KEY — chave dos campos sensíveis (Q-18 / M-04)

## Regra
- Em produção (`NODE_ENV=production`) a variável `FIELD_ENCRYPTION_KEY` é **obrigatória**. Ausente ou inválida,
  a primeira gravação ou leitura de campo sensível falha com erro claro; nunca se grava texto claro.
- Formato válido: 64 caracteres hexadecimais (`openssl rand -hex 32`) ou texto com ao menos 32 bytes.
- Fora de produção, sem a chave: `transactions.ts` grava texto claro (explícito) e o autocadastro usa o segredo
  de desenvolvimento. Chave definida porém inválida falha em qualquer ambiente.
- Ponto único de decisão: `getFieldEncryptionKey` (gravação) e `getFieldDecryptionKeys` (leitura) em
  `packages/domain/src/crypto/field-key.ts`.

## Compatibilidade com dados já gravados (não quebra nada existente)
- O segredo MFA continua cifrado com `SESSION_SECRET` (derivado de `AUTH_SECRET`). **Não foi alterado.**
- Campos do autocadastro gravados até hoje sem `FIELD_ENCRYPTION_KEY` estão cifrados com `AUTH_SECRET`.
  A leitura tenta `FIELD_ENCRYPTION_KEY` primeiro e depois `AUTH_SECRET` (somente para dados legados).
- Campos gravados por `transactions.ts` sem chave estão em texto claro; a leitura continua devolvendo esse valor.

## Pré-requisito de implantação
1. Gerar e definir `FIELD_ENCRYPTION_KEY` no ambiente de produção **antes** do deploy desta mudança.
2. Manter `AUTH_SECRET` inalterado (é a chave dos dados legados e do MFA).
3. Nunca rotacionar a chave sem migração de re-cifragem.

## Migração de re-cifragem (Q-18)
Ferramenta: `packages/db/src/reencrypt.ts` (percorredor) e `packages/domain/src/crypto/reencrypt.ts` (regra pura).
Cobre `User.address`, `User.emergencyContact`, `User.notes` e `User.guardianPhone`. O segredo MFA não entra
(continua com `SESSION_SECRET`).

O que faz, por campo:

| Situação encontrada | Resultado |
|---|---|
| Vazio | nada |
| Cifrado com `FIELD_ENCRYPTION_KEY` | nada |
| Cifrado com chave legada (`AUTH_SECRET`, `SESSION_SECRET`, chave extra) | re-cifrado com a chave atual |
| Texto claro (inclui `phone` solto no contato de emergência e campos soltos ao lado de `encryptedPayload`) | cifrado com a chave atual; o texto claro é removido |
| Nenhuma chave decifra | **não é alterado**; o ID do usuário é listado |

Garantias: idempotente (a segunda execução não altera nada); simulação por padrão; uma transação por usuário, com
trava por usuário e releitura dentro da transação (não sobrescreve edição concorrente do perfil); a saída traz só
contagens e IDs, nunca valores nem chaves; ao aplicar, registra um `AuditLog` `FIELD_REENCRYPTION` apenas com contagens.

### Execução em produção
1. Fazer backup do banco (ver `database-backup.yml`) e confirmar que o backup restaura.
2. Definir `FIELD_ENCRYPTION_KEY` e manter `AUTH_SECRET` e `SESSION_SECRET` com os valores atuais.
3. Simulação (não grava): `pnpm --filter @revezo/db reencrypt:fields`
4. Conferir a tabela: `UNDECRYPTABLE` deve ser 0. Se não for, informar a chave anterior em
   `FIELD_ENCRYPTION_LEGACY_KEYS` (separadas por vírgula) e repetir a simulação.
5. Aplicar: `pnpm --filter @revezo/db reencrypt:fields -- --apply`
6. Repetir a simulação: `ENCRYPT_PLAIN` e `REENCRYPT` devem ser 0 (idempotência).
7. Só depois, em uma mudança separada, remover o fallback de leitura com `AUTH_SECRET`
   (`getFieldDecryptionKeys`).

### Critério de pronto para remover o fallback de leitura com `AUTH_SECRET`
Toda leitura que só foi decifrada por uma chave que não é a principal (aqui, `AUTH_SECRET`) incrementa um contador
em `packages/domain/src/crypto/aes.ts` (`getLegacyKeyReadCount`) e emite o log
`[security] LEGACY_FIELD_KEY_READ count=N` (na 1ª ocorrência e a cada 100). O log não traz valor, chave nem ID.
O contador é por processo (em ambiente serverless, cada instância tem o seu); use a busca de logs, não o valor isolado.

O fallback só pode ser removido quando TODOS forem verdadeiros:
1. A re-cifragem foi aplicada em produção e a simulação seguinte mostra `ENCRYPT_PLAIN = 0`, `REENCRYPT = 0` e
   `UNDECRYPTABLE = 0` para os quatro campos.
2. Há um backup anterior à aplicação, com restauração testada (rollback).
3. Nos logs de produção, nenhuma ocorrência de `LEGACY_FIELD_KEY_READ` durante pelo menos 14 dias consecutivos após
   a aplicação, cobrindo as rotas de perfil, aprovações, exportação LGPD e listagem de membros.
4. Nenhum dado novo foi gravado com `AUTH_SECRET` (o autocadastro usa `FIELD_ENCRYPTION_KEY` desde o ADR-023).

Remoção: mudança separada que tira `AUTH_SECRET` de `getFieldDecryptionKeys` e o teste de compatibilidade
correspondente. O segredo MFA (`SESSION_SECRET`) não é afetado.

### Passo a passo em produção (sempre simulação primeiro)
1. Backup + teste de restauração; congelar mudanças de perfil não é necessário (há trava por usuário).
2. Simulação: `pnpm --filter @revezo/db reencrypt:fields`. Guardar a saída (só contagens e IDs).
3. Se `UNDECRYPTABLE > 0`, localizar a chave antiga (`FIELD_ENCRYPTION_LEGACY_KEYS`), repetir a simulação. Não aplicar
   enquanto houver indecifráveis sem decisão registrada.
4. Aplicar: `pnpm --filter @revezo/db reencrypt:fields -- --apply` (grava `AuditLog FIELD_REENCRYPTION`).
5. Nova simulação: tudo zerado (idempotência). Acompanhar os logs `LEGACY_FIELD_KEY_READ` pelo período do critério.
6. Registrar data, executor e contagens no ticket de implantação.

Códigos de saída: `0` ok; `1` configuração inválida ou falha; `2` há campos indecifráveis (não alterados).

### Rotação futura
Para trocar `FIELD_ENCRYPTION_KEY`: definir a nova em `FIELD_ENCRYPTION_KEY`, a antiga em
`FIELD_ENCRYPTION_LEGACY_KEYS` e rodar a mesma ferramenta. Nunca trocar a chave sem rodá-la.

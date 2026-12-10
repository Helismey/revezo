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

## Migração pendente (fora deste PR)
- Re-cifrar com `FIELD_ENCRYPTION_KEY` os registros em texto claro (`notes`, `guardianPhone`, `address`,
  `emergencyContact`) e os cifrados com `AUTH_SECRET`; depois o fallback de leitura pode ser removido.
- Rotação futura exige a mesma ferramenta de re-cifragem.

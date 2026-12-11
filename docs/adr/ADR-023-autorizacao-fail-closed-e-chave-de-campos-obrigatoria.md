# ADR-023: Autorização que falha fechada e chave de campos sensíveis obrigatória

**Status:** Aceita | **Data:** 2026-12-10 | **Complementa:** ADR-005, ADR-012, ADR-016, ADR-020 | **Resolve:** Q-13, Q-16, Q-17, Q-18

## Contexto
A revisão de segurança de dezembro de 2026 encontrou quatro pontos em que a ausência de dado abria acesso em vez de negá-lo:

1. **Escopo de igreja (`can()` e `scope.ts`):** Pastor sem vínculos em `PastorChurch`, Ancião e USER sem `churchId` passavam na checagem de igreja. Se a consulta ao banco falhava, `getCurrentUserContext` devolvia um contexto montado só com a sessão, sem `churchId`. Em `scope.ts`, Pastor sem vínculos recebia filtro vazio (`{}`), a igreja pedida pelo cliente não era conferida contra as do Pastor, e Ancião sem `churchId` herdava a igreja enviada pelo cliente.
2. **Aprovação de troca:** a rota `trocas/aprovar` não passava por `can()`; a regra ficava duplicada em `approveSwapRequestWithLock`.
3. **Importação de membros:** o teto de 1.000 linhas valia só na prévia; a confirmação aceitava qualquer tamanho, sem rate limit.
4. **Criptografia de campos:** `FIELD_ENCRYPTION_KEY` era opcional. Sem ela, observações e dados de responsáveis eram gravados em texto claro, e cada ponto de uso tinha um fallback diferente (`SESSION_SECRET`, `AUTH_SECRET` ou nulo).

## Decisão
**Regra geral: dado ausente nega; nunca libera.**

1. **Escopo (`can()`):** fora o ADMIN_MASTER, acesso a recurso de igreja exige vínculo com essa igreja. Pastor só acessa igrejas de `PastorChurch`; Ancião e USER só a própria `churchId`; `churchId` nulo significa "sem igreja" e não desliga a checagem.
2. **Contexto:** `getCurrentUserContext` devolve `null` (a rota responde 401) se o usuário não existe mais ou se o banco falha.
3. **Escopo de consulta (`scope.ts`):** `isInChurchScope` e `build*ScopeWhere` negam (`{ id: '__DENIED_EMPTY__' }`) para Pastor sem vínculos, para igreja pedida fora do vínculo do Pastor e para Ancião ou USER sem `churchId`. A igreja de Ancião e USER vem sempre do usuário, nunca do cliente. ADMIN_MASTER continua global.
4. **Aprovação de troca:** nova ação `swap:approve` em `can()`. Aprovam o gestor do departamento, o ADMIN_MASTER, e Pastor ou Ancião apenas da igreja do departamento. Departamento sem `churchId`, Pastor sem igrejas e Ancião sem igreja são negados. A negação responde 403 com a mesma mensagem para pedido inexistente (não revela existência) e grava `SWAP_REQUEST_REVIEW_DENIED` em `AuditLog`.
5. **Importação:** `MAX_IMPORT_ROWS = 1000` e `MAX_IMPORT_FILE_SIZE_BYTES` (5 MB) em `@revezo/contracts`; o teto vale no schema de confirmação e em `batchImportMembersWithAudit`; a rota de confirmação limita o corpo (413), aplica rate limit de 10 por hora por usuário e devolve 400 para JSON inválido.
6. **Chave de campos:** em produção `FIELD_ENCRYPTION_KEY` é obrigatória e validada (64 hex ou ao menos 32 caracteres); ausente ou inválida, as operações falham fechadas e nunca gravam texto claro. Ponto único: `getFieldEncryptionKey` e `getFieldDecryptionKeys` (`packages/domain/src/crypto/field-key.ts`). A leitura tenta `FIELD_ENCRYPTION_KEY` e, só para dados legados, `AUTH_SECRET`. O segredo MFA continua com `SESSION_SECRET`.
7. **Migração de dados legados:** ferramenta `reencrypt:fields` (regra pura em `packages/domain/src/crypto/reencrypt.ts`, percorredor em `packages/db/src/reencrypt.ts`). Simulação por padrão, idempotente, uma transação por usuário, sem imprimir valores. Campo que nenhuma chave decifra não é alterado.

## Alternativas avaliadas
- **Manter o fallback de chave por ambiente:** descartada; esconde configuração ausente e mistura três segredos com ciclos de vida diferentes.
- **Row Level Security no banco para o isolamento:** continua sendo reforço planejado (ADR-005), mas não substitui a negação por padrão na aplicação.
- **Corrigir só `can()`:** insuficiente; `scope.ts` monta os filtros de consulta e tinha as mesmas brechas.
- **Rotas de troca com regra própria (status quo):** descartada; duas fontes da regra divergem com o tempo.

## Consequências
- **Mais fácil:** uma regra só para "quem pode o quê em qual igreja"; erro de configuração aparece na primeira operação, não como vazamento silencioso.
- **Efeito visível:** Pastor sem vínculos, e Ancião ou USER sem `churchId`, passam a ver listas vazias; departamentos sem `churchId` ficam sem aprovação de troca por Pastor ou Ancião.
- **Pré-requisitos de implantação:** definir `FIELD_ENCRYPTION_KEY` (`openssl rand -hex 32`) antes do deploy; conferir no banco os usuários e departamentos acima; só então executar a migração de re-cifragem, com backup (runbook em `docs/security/field-encryption-key.md`).
- **Pendente:** remover o fallback de leitura com `AUTH_SECRET` depois que a migração for aplicada e conferida em produção. Critério de pronto e passo a passo em `docs/security/field-encryption-key.md`: a leitura por chave legada é contada e logada (`LEGACY_FIELD_KEY_READ`, sem dado pessoal); remover só após 14 dias sem ocorrências e simulação zerada.
- **Termo de cadastro (SEC-13):** o texto passa a explicitar a finalidade eclesiástica (LGPD art. 11) e a versão vigente (`CURRENT_TERMS_VERSION = 'v2.0'`, em `@revezo/contracts`) é gravada em `User.termsVersion` pelo servidor. Sem migration (a coluna já existia).
- **Testes:** `authz-scope-fail-closed.test.ts` (7 dos 13 casos falham no código antigo), `reencrypt.test.ts` e a suíte de integração com banco real; o e2e agora semeia o usuário da sessão fictícia, pois `getCurrentUserContext` falha fechado.

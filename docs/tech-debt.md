# Dívida técnica

Prioridade = (Impacto + Risco) x (6 - Esforço). Escalas de 1 a 5.

Itens resolvidos saem desta tabela; o histórico fica no git e nos ADRs (ADR-003 WhatsApp multi-provedor, ADR-014 backup e keepalive). A auditoria detalhada, com o bloco "Resolvido", está em `docs/analise-projeto.md`.

| # | Item | Categoria | Impacto | Risco | Esforço | Prioridade | Plano |
|---|---|---|---|---|---|---|---|
| 1 | `@@unique([slotId, userId])` em `Assignment` | Banco / regras | 4 | 4 | 2 | 32 | Seguir a ordem do item ARCH-01/05 de `docs/analise-projeto.md`: lock + `checkEligibility` nos 6 pontos de escrita, dedupe de `(slotId, userId)`, migration da constraint, helper único |
| 2 | Re-cifragem em produção e remoção do fallback de leitura com `AUTH_SECRET` | Segurança / dados | 4 | 5 | 2 | 36 | Rodar `reencrypt:fields` com `FIELD_ENCRYPTION_KEY` definida, confirmar zero legado, remover o fallback (ADR-023, `docs/security/field-encryption-key.md`) |
| 3 | Cobertura de testes do motor | Testes | 4 | 4 | 2 | 32 | Testes obrigatórios desde a Fase 1; falta teste de concorrência com `Promise.all` no Postgres (hoje `concurrency.test.ts` simula o lock em memória) |
| 4 | Fatiar `packages/db/src/transactions.ts` (4.054 linhas) | Arquitetura | 3 | 3 | 4 | 12 | Dividir por domínio no padrão de `transactions/programs.ts` e `transactions/churches.ts`, reexportando em `index.ts` |
| 5 | Uso de `any` e `as any` (53 ocorrências fora de testes) | Qualidade | 3 | 3 | 3 | 18 | Regra de lint incremental por pacote (hoje `lint` é só `tsc --noEmit`, sem ESLint), começando por `packages/domain/src/authz/scope.ts` e `packages/db`; sem justificativa em comentário não entra (`.agent/rules/02-codigo.md`) |
| 6 | Postgres no e2e do Nightly | Testes / CI | 2 | 2 | 1 | 15 | Serviço `postgres:16-alpine`, `migrate deploy` e `db:seed` já estão em `.github/workflows/nightly.yml`; falta ampliar o smoke para cenários que exercitem o banco (escalar, desmarcar com substituição) e verificar a primeira execução noturna verde |

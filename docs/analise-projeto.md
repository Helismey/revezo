# Auditoria Técnica e Arquitetural — Revezo (`escala-igreja`)

**Data da auditoria:** 16/10/2026  
**Escopo:** Monorepo completo (`apps/web`, `packages/domain`, `packages/contracts`, `packages/db`, `.github/workflows`, `docs/` e `.agent/rules/`)  
**Modo de execução:** Somente leitura (nenhum arquivo de código-fonte, configuração ou banco de dados foi alterado)  
**Revisão de 10/12/2026:** os itens entregues foram conferidos no código e movidos para o bloco "Resolvido"; as seções seguintes descrevem só o que segue aberto. Os IDs (SEC-nn, PERF-nn, OPS-nn, ARCH-nn, UX-nn) são os da auditoria original e não mudam.

---

## 0. Mapeamento Estrutural do Projeto

Foto de 16/10/2026, com referências corrigidas em 10/12/2026. Toda a árvore do monorepo foi inspecionada:

- **Orquestração e Raiz**: Monorepo gerenciado com `pnpm@9.15.9` (`pnpm-workspace.yaml`) e Turborepo (`turbo.json`), TypeScript estrito compartilhado (`tsconfig.base.json`), Vitest na raiz (`vitest.config.mjs`), Playwright (`playwright.config.ts`) e PostgreSQL local via `docker-compose.yml`.
- **`packages/domain` (28 módulos puros + 24 arquivos de teste)**:
  - *Motor de escala (`src/scheduling/`)*: `conflict.ts`, `daily-limit.ts`, `availability.ts`, `eligibility.ts`, `ranking.ts`, `auto-scheduler.ts`, `auto-substitution.ts`, `swap-rules.ts`, `cloning.ts`, `recurrence.ts`, `overload-detector.ts`.
  - *Autorização e Escopo (`src/authz/`)*: `can.ts` (38 ações RBAC + hierarquia eclesiástica), `scope.ts` (filtros anti-IDOR), `sanitization.ts`.
  - *Autenticação e Criptografia (`src/auth/`, `src/crypto/`)*: `password.ts` (`scrypt`), `session.ts`, `totp.ts` (RFC 6238), `action-token.ts`, `app-token.ts`, `rate-limiter.ts` (`InMemoryRateLimiter` + `HybridRateLimiter` Upstash REST), `aes.ts` (AES-256-GCM).
  - *Notificações, Calendário, LGPD, Tema e Segurança Web*: `reminder-calculator.ts`, `message-templates.ts`, `webhook-security.ts`, `ics-generator.ts`, `profile.ts`, `contrast.ts`, `web-security.ts`, `menu.ts`.
- **`packages/contracts` (12 schemas Zod)**: Contratos compartilhados para `auth`, `member`, `department`, `program`, `scheduling`, `availability`, `swap`, `notification`, `action-token`, `audit`, `report` e `church`.
- **`packages/db` (Prisma 7.10 + Persistência + Auditoria; era 5.22 na data da auditoria)**:
  - `prisma/schema.prisma` (420 linhas): **9 enums** (`GlobalRole`, `AccountStatus`, `DepartmentRole`, `AssignmentStatus`, `SwapStatus`, `AvailabilityKind`, `ChannelName`, `ReminderKind`, `TokenPurpose`) e **20 models** (`ChurchSettings`, `Church`, `PastorChurch`, `User`, `Department`, `DepartmentFunction`, `DepartmentMember`, `MemberFunction`, `Program`, `ProgramDepartment`, `ProgramSlot`, `Assignment`, `Availability`, `NotificationLog`, `PushSubscription`, `RefreshToken`, `ActionToken`, `AuditLog`, `FeatureFlag`, `SwapRequest`).
  - `prisma/migrations/`: 4 migrations SQL em 10/12/2026 (as 3 iniciais mais a de `dedupeKey` em `NotificationLog`).
  - `src/client.ts` (68 linhas): Singleton do Prisma com Proxy (`wrapClientWithAuditGuard`) que bloqueia `update`, `updateMany`, `upsert`, `delete` e `deleteMany` em `AuditLog`.
  - `src/audit.ts` (581 linhas): Mascaramento de PII, sanitização recursiva de metadados, consulta paginada de auditoria e histórico de escalas.
  - `src/transactions.ts` (4.054 linhas em 10/12/2026): ainda concentra a maior parte das transações; já existem `src/transactions/helpers.ts` (`acquireUserLock`, `findAndAssignSubstituteInternal`, `validateSwapTargetCandidateInTx`), `src/transactions/programs.ts` (`createBatchProgramsWithAudit`, ajuste e aprovação de escalas, `removeAssignmentWithAudit`) e `src/transactions/churches.ts` (reserva de notificações por `dedupeKey`). `confirmAssignmentWithAudit`, `declineAssignmentWithAudit` e `declineWithAutoSubstitution` continuam em `transactions.ts`.
- **`apps/web` (Next.js 16.5 App Router, React 19, Tailwind CSS 4, PWA e Capacitor 9; eram Next 15.5.15, Tailwind 3 e Capacitor 6 na data da auditoria)**:
  - **21 páginas** (`src/app/**/page.tsx`), **16 Client Components de página** (`*Client.tsx`), **12 componentes compartilhados** (`src/components/`), **5 Server Actions** (`handleLogout` em `layout.tsx:94`, `confirmAction` e `declineAction` duplicadas em `page.tsx` e `minha-escala/page.tsx`) e **48 rotas de API** (`src/app/api/**/route.ts`).
  - **Notificações (`src/services/notifications/`)**: `dispatcher.ts`, `swap-and-sub-notifications.ts`, canais (`push-channel.ts`, `email-channel.ts`, `whatsapp-channel.ts`, `sms-channel.ts`) e 4 provedores WhatsApp (`evolution`, `zapi`, `meta-cloud`, `simulation`).
  - **PWA & Mobile**: `public/sw.js`, `public/manifest.json`, `capacitor.config.ts`, `src/lib/capacitor-adapter.ts`, `src/lib/capacitor-push.ts` e projetos nativos `android/` e `ios/`.
- **Jobs/Cron e Pipelines**:
  - `apps/web/vercel.json`: `/api/cron/keepalive` (`0 3 * * *`) e `/api/cron/reminders` (`0 11 * * *`).
  - `.github/workflows/`: `ci.yml`, `nightly.yml`, `security.yml`, `cron-reminders.yml`, `database-backup.yml` e `.github/dependabot.yml`.

- **Edge/proxy**: `apps/web/src/proxy.ts` (antes `middleware.ts`; renomeado no Next 16) concentra CSP, cabeçalhos, CSRF por `Origin`/`Referer` e redirecionamento de sessão.

---

## Resolvido (verificado no código em 10/12/2026)

Cada linha foi conferida no código atual, não só em mensagens de commit. A coluna "Resíduo" indica o que sobrou e foi para o plano de ação.

| ID | O que foi entregue | Evidência no código | Resíduo |
| :---: | :--- | :--- | :--- |
| **SEC-01 / OPS-01** | Sem fallback de `AUTH_SECRET` em produção; workflows usam `AUTH_SECRET` e `NEXT_PUBLIC_APP_URL` | `resolveSessionSecret()` em `apps/web/src/lib/auth-service.ts` lança erro com `NODE_ENV=production` se faltar ou tiver menos de 32 caracteres; `ci.yml` e `nightly.yml` definem `AUTH_SECRET` e não há `NEXTAUTH_SECRET` em `.github/` | `swap-and-sub-notifications.ts` ainda lê `NEXTAUTH_URL` como segundo fallback de URL. O fallback de **leitura** com `AUTH_SECRET` para dados cifrados antigos segue até a re-cifragem em produção |
| **SEC-02** | IDOR das Server Actions de confirmar e desmarcar | `confirmAssignmentWithAudit`, `declineAssignmentWithAudit` e `declineWithAutoSubstitution` (`packages/db/src/transactions.ts`) comparam `assignment.userId` com `actorId`, registram `IDOR_ATTEMPT` no `AuditLog` e negam; as actions passam `currentSession.userId` | A guarda é `if (actorId && ...)`: `actorId` ainda é opcional nos tipos. Tornar obrigatório |
| **SEC-03** | Token mágico de E2E fora de produção | `apps/web/src/lib/e2e-mock-token.ts` exige `ALLOW_E2E_MOCK_TOKENS=true` e nunca vale em produção (PR #107) | Nenhum |
| **SEC-04** | Campos sensíveis cifrados e dados de menor persistidos | `registerVolunteer` cifra `address`, `emergencyContact`, `notes` e `guardianPhone` e grava `isMinor`, `guardianName` e `guardianConsentAt`; `updateUserProfileWithAudit` cifra endereço, contato de emergência e notas (ADR-023, `FIELD_ENCRYPTION_KEY` obrigatória) | Re-cifragem dos dados legados em produção |
| **SEC-05** | PII mascarada no Server Component | `membros/page.tsx`, `departamentos/page.tsx` e `aprovacoes/page.tsx` aplicam `maskEmail`/`maskPhoneNumber` e omitem `birthDate` conforme o escopo antes de serializar | Nenhum |
| **SEC-06** | Aprovação e rejeição de cadastro com escopo de departamento | `aprovar/route.ts` e `rejeitar/route.ts` chamam `can(..., 'registration:approve' / 'registration:reject', { departmentId })` | Nenhum |
| **SEC-07 (parcial)** | Loop `/` <-> `/login` com cookie obsoleto | `proxy.ts` só redireciona se o payload do cookie estiver ativo e dentro do prazo, usa cookie de "bounce" e apaga o cookie obsoleto (PR #136) | `lastActiveAt` e invalidação de sessão após reset de senha seguem abertos (ver 4.1) |
| **SEC-08** | Cache do Service Worker limpo no logout | `clearClientUserCache()` chamado em `Navbar.tsx` e `MobileBottomNav.tsx` | Cabeçalho `Clear-Site-Data` não adotado; opcional |
| **SEC-09** | Open redirect no login | `login/page.tsx` só aceita `from` que comece com `/`, não com `//` e sem `\` | Nenhum |
| **SEC-10** | CSRF sem `Origin` | `proxy.ts` nega método mutante em `/api/*` sem `Origin`, `Referer` nem `X-Requested-With`, e nega origem não permitida | Nenhum |
| **SEC-11** | Webhook de WhatsApp fail-closed | `api/webhooks/whatsapp/route.ts` responde erro em produção se `WEBHOOK_SECRET` estiver ausente | Nenhum |
| **ARCH-02** | Fuso em programas recorrentes | `createBatchProgramsWithAudit` (agora em `packages/db/src/transactions/programs.ts`) usa `parseSaoPauloDateTimeToUtc` do domínio, sem `Date.UTC` | Nenhum |
| **ARCH-03** | Remoção de escala sem transação | `api/escalas/remover/route.ts` chama `removeAssignmentWithAudit` (`transactions/programs.ts`) | Nenhum |
| **ARCH-08** | Dependência de planilha sem ADR | ADR-020 atualizado: o servidor lê `.xlsx` com `read-excel-file` e CSV com `papaparse`; `xlsx` (SheetJS) saiu de `apps/web/package.json` | Nenhum |
| **ARCH-09** | Código morto do Supabase | `apps/web/src/lib/` só tem `auth-service.ts`, `capacitor-*.ts` e `e2e-mock-token.ts` | Pacotes `@supabase/*` ainda em `package.json` (PERF-07) |
| **Regra 4 (aviso ao gestor)** | Gestores recebem aviso de substituição e de vaga aberta | `swap-and-sub-notifications.ts` avisa o substituto e os gestores e alerta vaga sem substituto; o cron emite `OPEN_SLOT` (`open-slot-alert.ts`, `cron/reminders/route.ts`) | Nenhum |
| **Regra 5 / OPS-04 / `NotificationLog`** | Idempotência de lembretes no banco | `NotificationLog.dedupeKey String? @unique`, reserva atômica em `transactions/churches.ts`, ADR-022. Vercel Cron e GitHub Actions podem coexistir sem duplicar | Q-19 (monitoramento de falhas e reservas órfãs) |
| **PERF-03** | Estatística de carga de 60 dias | O helper de substituição filtra `userId in memberIds` e `slot.startsAt` e inclui `PENDING_APPROVAL` (`transactions/helpers.ts`) | Nenhum |
| **PERF-05 (parcial)** | Índice de disponibilidade e unicidade de notificação | `@@index([userId, kind])` em `Availability`; `dedupeKey @unique` | `@@unique([slotId, userId])` em `Assignment` segue aberto (ARCH-01/05) |
| **OPS-02** | Postgres no job `e2e-smoke` do Nightly | `nightly.yml` sobe `postgres:16-alpine`, roda `prisma migrate deploy` e `db:seed` antes do E2E | Nenhum |
| **OPS-03** | Mutação no Nightly e Stryker em mais arquivos | `nightly.yml` roda `pnpm test:mutation`; `stryker.config.json` cobre 7 arquivos (inclui `eligibility`, `auto-scheduler`, `ranking` e `can`) | Ampliação além disso adiada |
| **OPS-05** | Health check sem banco | `api/v1/health/route.ts` faz `SELECT 1` e devolve 503 em falha | Nenhum |
| **UX-01** | Zoom bloqueado no celular | `viewport` em `layout.tsx` não tem mais `maximumScale` nem `userScalable` | Nenhum |
| **UX-02** | Botões de gestão em departamentos alheios | `EscalasClient.tsx` usa `managedDepartmentIds.includes(slot.departmentId)` | Nenhum |
| **UX-04 / UX-05** | Modais sem semântica e diálogos nativos | `components/Modal.tsx` com `role="dialog"`/`aria-modal` e `confirm()` assíncrono do design system; não restam `window.confirm/prompt/alert` nem `fixed inset-0` avulsos em `apps/web/src` | Nenhum |
| **UX-06 (parcial)** | Fronteiras de carregamento e erro | `apps/web/src/app/loading.tsx` e `error.tsx` existem | Fatiar os Client Components grandes, baixa prioridade |
| **Next 16 / proxy** | `middleware.ts` virou `proxy.ts` | `apps/web/src/proxy.ts`; trilha de majors concluída (ver `docs/roadmap.md`) | Nenhum |

### Adiado (sem telemetria ou demanda)

Não há métrica de produção nem demanda que justifique agora; reavaliar quando houver dado real.

- **PERF-01** (N+1 e `sleep(1500)` no cron de lembretes): `maxDuration = 60` já está declarado e o volume de uma igreja é pequeno. Reavaliar com a primeira medição de duração do cron em produção.
- **PERF-02** (transações longas de importação e criação em lote): o `timeout` de 30 s já está nos `$transaction`; a pré-carga em lote só vale se aparecer `P2028` ou lote grande real.
- **Ampliação do Stryker além dos 7 arquivos atuais** (por exemplo `availability.ts`, `swap-rules.ts`) e endurecimento do limiar: sem evidência de mutante sobrevivente relevante.
- **Capacitor 9.0.2 e `cap migrate` nos projetos nativos**: os plugins JS já estão em `^9.0.2` e `^9.1.1` no `package.json`; a migração dos projetos `android/` e `ios/` exige JDK 17+ e dispositivo, e só entra se houver demanda por app nativo.

### Perguntas abertas (Q-nn) e a relação com os IDs

Os Q-nn de `docs/requirements.md` nasceram depois da auditoria; nem todos têm ID nela.

| Q | Tema | Relação com os IDs | Estado |
| :---: | :--- | :--- | :--- |
| Q-10 | Como medir desempenho (RNF-04) | Pré-requisito de PERF-01, PERF-02 e PERF-06 (sem linha de base não há como priorizar) | Aberta |
| Q-11 | Armazenamento de fotos e logo | Sem ID na auditoria (RF-21) | Aberta |
| Q-12 | `createdByRole` e proteção hierárquica em departamentos | Sem ID na auditoria; toca `can()` e `scope.ts` (ver ARCH-07) | Aberta |
| Q-13 | Brechas de `can()` e `scope.ts` (fail-closed) | Complementa SEC-02 e SEC-06 | Resolvida (ADR-023) |
| Q-14 | Revogação e validade do link de calendário | Sem ID na auditoria (RF-20) | Aberta |
| Q-15 | Teto de membros por igreja | Alimenta PERF-02 e PERF-06 | Aberta |
| Q-16 | Teto de 1.000 linhas também na confirmação da importação | Relacionada a PERF-02 | Resolvida (PR #112) |
| Q-17 | Aprovação de troca por `swap:approve` | Relacionada a ARCH-01/05 (fluxo de trocas) | Resolvida (PR #114) |
| Q-18 | `FIELD_ENCRYPTION_KEY` obrigatória em produção | Fecha SEC-04 no código; re-cifragem em produção pendente | Resolvida no código; execução pendente |
| Q-19 | Monitoramento de falha do cron e reservas órfãs | Continuação de PERF-01 e da Regra 5 (ADR-022) | Aberta |

---

## 1. Resumo Executivo

### Notas por Área na data da auditoria (16/10/2026, 0 a 10)

Mantidas como foto histórica; não foram recalculadas após as correções.

| Área | Nota | Justificativa Técnica Resumida |
| :--- | :---: | :--- |
| **Regras de Negócio (Domínio vs. Integração)** | **6,5 / 10** | O núcleo puro em `@revezo/domain` é excelente (9,5/10), mas a integração em `packages/db/src/transactions.ts` e `apps/web` possui **bypasses graves**: geração automática aplicada, ajustes de escala preliminar e trocas não revalidam conflito nem limite diário; não há lock pessimista no banco; e o gestor nunca é notificado na substituição automática ou vaga aberta. |
| **Segurança (SecOps / OWASP / LGPD)** | **5,8 / 10** | Boa base (scrypt, TOTP, Proxy de `AuditLog`, headers HTTP), porém comprometida por **segredo hardcoded de fallback** em produção (`AUTH_SECRET`), **IDOR nas Server Actions** de confirmar/desmarcar escala, **backdoor de teste ativo em produção**, dados sensíveis (endereço, notas, emergência) em texto claro no banco, descarte dos dados de responsável de menor no autocadastro e vazamento de PII no payload RSC. |
| **Performance e Banco de Dados** | **6,2 / 10** | Uso adequado de SSR inicial, mas há N+1 em `dispatcher.ts` e no cron de lembretes (com `sleep(1500)` sequencial que estoura timeout em escala), transações interativas longas sem timeout ajustado (`batchImportMembersWithAudit`, `createBatchProgramsWithAudit`), paginação em memória (`getScheduleHistory`) e ausência de constraint única `@@unique([slotId, userId])`. |
| **DevOps e Infraestrutura** | **7,2 / 10** | Pipelines bem estruturados (CI, backup GPG, security scan, Dependabot), mas `ci.yml` e `nightly.yml` configuram `NEXTAUTH_SECRET` em vez de `AUTH_SECRET`, o job E2E no `nightly.yml` não sobe PostgreSQL, e o teste de mutação (Stryker) cobre apenas 3 arquivos e não roda no CI/Nightly. |
| **Qualidade de Código e Arquitetura** | **6,8 / 10** | Fronteira de `@revezo/domain` e `@revezo/contracts` bem respeitada, mas `packages/db/src/transactions.ts` tornou-se um *God File* de **4.808 linhas**, há código morto do Supabase (`lib/client.ts`, `lib/server.ts`, `lib/middleware.ts`), banco acoplado sem interface de repositório, triplicação da lógica de substituição e centenas de usos de `any`. |
| **UI/UX e Acessibilidade Mobile** | **7,0 / 10** | Identidade visual coesa, 100% pt-BR e boa navegação mobile, mas o `layout.tsx` **bloqueia o zoom no celular (`userScalable: false`)**, modais não têm `role="dialog"`/`aria-modal`, há uso de `prompt()`/`confirm()`/`alert()` nativos, botões de gestão aparecem em departamentos onde o usuário é apenas membro, e há **bug de fuso horário (-3h)** entre programas avulsos e recorrentes. |
| **Média Geral Ponderada** | **6,5 / 10** | Arquitetura bem concebida no domínio, mas com falhas críticas na camada transacional (`packages/db`) e de aplicação (`apps/web`) que precisam ser corrigidas antes de operação real em produção. |

### Riscos residuais em 10/12/2026

1. **[ALTO] Invariantes de escala sem constraint no banco**: há `pg_advisory_xact_lock` por usuário em `assignMemberWithLock`, auto-escala, troca, ajuste e substituição, mas a validação de elegibilidade ainda não é um portão único (cada ponto repete `findConflictingAssignment` e `wouldExceedDailyLimit` ou usa helper próprio) e `Assignment` não tem `@@unique([slotId, userId])`. Ver item ARCH-01/05.
2. **[ALTO] Dados legados e `AUTH_SECRET` em produção**: a re-cifragem (`reencrypt:fields`) ainda não rodou em produção; enquanto isso, a leitura mantém fallback com `AUTH_SECRET`.
3. **[MÉDIO] Sessões web não invalidadas na troca de senha** (SEC-07, restante).
4. **[MÉDIO] `transactions.ts` com 4.054 linhas e uso de `any`** (ARCH-04 e ARCH-07) encarecem cada mudança nas regras 1 a 4.
5. **[BAIXO] Cron de lembretes sem observabilidade** (Q-19) e sem medição de desempenho (Q-10).

---

## 2. Pontos Positivos (O que está bem feito e deve ser mantido)

1. **Núcleo de Domínio Puro e Testado (`packages/domain`)**:
   - Os 28 módulos em `packages/domain/src/` não possuem nenhuma dependência de banco de dados, Next.js ou DOM, permitindo reuso direto no web e no app mobile (Capacitor) e execução rápida de testes unitários e de propriedade (`fast-check` em `packages/domain/test/scheduling-properties.test.ts`).
2. **Modelagem Correta de Intervalos Semiabertos e Dia Civil em `America/Sao_Paulo` no Domínio**:
   - `hasTimeOverlap` (`packages/domain/src/scheduling/conflict.ts:25-45`) aplica `sA < eB && sB < eA`, permitindo escalas contíguas (`09:00–10:00` e `10:00–11:00`).
   - `getLocalDateString` (`packages/domain/src/scheduling/daily-limit.ts:18-32`) usa `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', ... })` com cache de instâncias `Intl.DateTimeFormat` (`formatterCache`, `daily-limit.ts:7`), evitando recriação custosa em loops.
3. **Imutabilidade de Auditoria por Proxy e Sanitização de Metadados (`packages/db/src/client.ts` e `audit.ts`)**:
   - `wrapClientWithAuditGuard` (`packages/db/src/client.ts:33-57`) intercepta tanto o `prisma` principal quanto o cliente transacional `tx` para impedir `update`, `upsert` e `delete` na tabela `AuditLog`.
   - `sanitizeAuditMeta` (`packages/db/src/audit.ts:45-82`) redige chaves sensíveis (`password`, `token`, `secret`, `cookie`) e mascara e-mails e telefones recursivamente.
4. **Criptografia e Primitivas de Autenticação Zero-Dependency (`packages/domain/src/auth/` e `crypto/aes.ts`)**:
   - Senhas com `crypto.scryptSync` (`N=16384, r=8, p=1, keylen=64`) e comparação constante via `timingSafeEqual` (`packages/domain/src/auth/password.ts:62-99`).
   - Implementação própria enxuta de TOTP RFC 6238 (`packages/domain/src/auth/totp.ts:1-174`) e AES-256-GCM autenticado (`packages/domain/src/crypto/aes.ts:1-80`).
   - Rotação de Refresh Token mobile com detecção de reuso por `familyId` (`packages/domain/src/auth/app-token.ts:64-94` e `packages/db/src/transactions.ts:1297-1410`).
5. **Prevenção contra CSV Injection e Validação de Upload por Magic Bytes**:
   - `sanitizeCsvCell` (`packages/domain/src/member/profile.ts:151-164`) neutraliza fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`) na exportação CSV.
   - `validateUploadedImageBuffer` (`packages/domain/src/security/web-security.ts:158-221`) valida assinaturas binárias reais (JPEG, PNG, WebP), bloqueia SVG/XSS e `stripImageMetadata` (`apps/web/src/app/api/upload/route.ts:24-127`) remove segmentos APP1/EXIF/GPS de JPEGs e chunks tEXt/eXIf de PNGs sem dependências nativas pesadas.

---

## 3. Matriz de Regras de Negócio e Pontos de Atenção

### 3.1. Estado atual das 6 regras invioláveis (10/12/2026)

O diagnóstico detalhado de 16/10 (bypasses de conflito e limite diário em auto-escala, ajuste e trocas, e ausência de lock) foi superado em parte: o lock por usuário existe em todos esses fluxos e a substituição automática passa pelo helper `findAndAssignSubstituteInternal`. O que resta é consolidar a verificação (item ARCH-01/05 da seção 4).

| # | Regra | Estado | Pendência |
| :-: | :--- | :---: | :--- |
| 1 | Sem sobreposição de horário | Parcial | Verificação repetida por ponto de escrita em vez de portão único; sem constraint de banco (só lock de aplicação) |
| 2 | Máximo de 2 escalas por dia (`America/Sao_Paulo`) | Parcial | Mesma pendência da regra 1 |
| 3 | Preferência de dias e desempate por menor carga recente | Implementada | `statsMap` calculado no helper de substituição |
| 4 | Desmarcar: substituto automático e aviso ao substituto e ao gestor | Implementada | Nenhuma conhecida; manter os testes de integração |
| 5 | Lembretes 7, 2 e 1 dia, apenas para escalados ativos | Implementada | Q-19: observabilidade e reservas órfãs |
| 6 | Autocadastro `PENDENTE` sem acesso a dados | Implementada | Nenhuma |

Ponto de atenção que permanece válido: a concorrência é garantida só na aplicação (lock advisory), e `packages/domain/test/concurrency.test.ts` simula o lock em memória. Um teste com `Promise.all` contra o Postgres do CI cobriria a lacuna.


### 3.2. Limites de Planos Gratuitos Verificados nas Fontes Oficiais

Conforme exigido no item 5 do modo de trabalho, os limites abaixo foram conferidos nas documentações oficiais vigentes:

| Provedor / Serviço | Limites Oficiais Verificados do Plano Gratuito | Impacto na Arquitetura Atual do Revezo |
| :--- | :--- | :--- |
| **Neon (Free Plan)** | • **Armazenamento:** 1 GB por projeto (cap de 20 GB na conta)<br>• **Compute:** 100 CU-hours/mês por projeto (~400h a 0.25 CU)<br>• **Scale-to-zero:** suspende após **5 min de inatividade** (cold start na próxima query)<br>• **Transferência (Egress):** 5 GB/mês<br>• **Point-in-time restore:** 6 horas | O scale-to-zero após 5 min é inevitável no Free Plan. A 1ª requisição após 5 min ocioso sofre cold start (~500ms a 3s). Os 100 CU-hours/mês folgam para uso semanal de igreja, desde que não haja polling constante. |
| **Supabase (Free Plan)** | • **Armazenamento DB:** 500 MB por projeto (~40–60 MB ocupados pelo sistema)<br>• **Pausa por inatividade:** projeto é **pausado após 7 dias sem queries**<br>• **Projetos ativos:** máx. 2 por organização<br>• **Egress:** 5 GB + 5 GB cached<br>• **Backups automáticos:** **0 dias** (não incluídos no plano gratuito) | O `/api/cron/keepalive` diário impede a pausa de 7 dias, e o workflow `.github/workflows/database-backup.yml` (`pg_dump` + GPG) supre a ausência de backup nativo no tier gratuito do Supabase. |
| **Vercel (Hobby Plan — Cron & Functions)** | • **Frequência mínima de Cron:** **1 vez por dia** (expressões com maior frequência falham no deploy)<br>• **Precisão de horário:** janela de **±59 minutos** (ex.: `0 11 * * *` pode rodar entre `11:00` e `11:59 UTC`)<br>• **Quantidade:** até 100 cron jobs por projeto (apenas em produção e em UTC)<br>• **Timeout máximo de Function (`maxDuration`):** até **300 segundos** no Hobby | `apps/web/vercel.json` usa crons diários (`0 3 * * *` e `0 11 * * *`), compatível com o Hobby. Porém, `cron/reminders/route.ts` não declara `export const maxDuration = 60` (ou `300`) e faz `sleep(1500)` sequencial por WhatsApp. |
| **GitHub Actions (Free Plan)** | • **Repositórios públicos:** minutos ilimitados em runners padrão<br>• **Repositórios privados:** **2.000 minutos/mês** (Linux = 1x, Windows = 2x, macOS = 10x) e **500 MB** de armazenamento de artefatos/cache<br>• **Concorrência:** até 20 jobs simultâneos | Os 5 workflows usam `ubuntu-latest` (1x). Com cron diário (`cron-reminders.yml`, `database-backup.yml`, `nightly.yml`) + pushes (`ci.yml`, `security.yml`), o consumo fica estimado em ~350–500 min/mês, dentro da cota de 2.000 min/mês em repositório privado. |
| **Resend (Free Plan — E-mail)** | • **Limite diário:** **100 e-mails/dia** (reset às 00:00 UTC)<br>• **Limite mensal:** **3.000 e-mails/mês**<br>• **Domínios verificados:** até 3 domínios<br>• **Contagem:** cada destinatário (`To`/`CC`/`BCC`) e e-mail recebido conta na cota | **Risco operacional real:** Em dias de culto com >100 voluntários somando lembretes D-7, D-2, D-1, confirmações e trocas, o limite duro de **100 e-mails/dia** do Resend Free pode ser atingido se o e-mail for o canal primário ou fallback principal. |

---


## 4. Achados em Aberto por Área

Só constam os itens que seguem abertos ou parciais; os entregues estão em "Resolvido".

### 4.1. Segurança, Controle de Acesso e LGPD (SecOps)

| ID | Severidade | Local (`arquivo:linha`) | Problema | Impacto | Recomendação | Esforço |
| :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **SEC-07** | **Média** | `apps/web/src/lib/auth-service.ts` e `packages/db/src/transactions.ts` (reset de senha) | O loop de redirecionamento já foi corrigido (ver Resolvido). Resta: 1) `lastActiveAt` nunca é atualizado a cada request; 2) cookies web não são revogados no servidor ao redefinir senha (não há `passwordChangedAt` nem `sessionVersion` no `User`). | Sessões web antigas continuam válidas até o fim da vigência (7 dias) após troca de senha. | Adicionar `passwordChangedAt` (ou `sessionVersion`) ao `User` e rejeitar sessões emitidas antes dele em `evaluateSessionValidity`. | **M** |
| **SEC-12** | **Média** | `apps/web/next.config.ts:7-8` (CSP) e `apps/web/src/proxy.ts` | Content Security Policy (CSP) inclui `'unsafe-inline'` na diretiva `script-src`. | Reduz a eficácia da CSP contra ataques de Cross-Site Scripting (XSS). | Adotar nonce por requisição no `proxy.ts` para scripts do Next.js em produção ou migrar para hashes estáticos. | **M** |
| **SEC-13** | **Baixa** | `docs/requirements.md:14,31` vs `apps/web/src/app/cadastro/page.tsx:297-312` | Na LGPD (Art. 5º, II e Art. 11), o vínculo com uma igreja denomina-se dado pessoal sensível (convicção religiosa). O termo no cadastro (`cadastro/page.tsx:297-312`) menciona tratamento de dados para escalas, mas não destaca explicitamente o consentimento específico para dado sensível religioso nem permite revogação simplificada sem exclusão total. | Risco de questionamento jurídico quanto à especificidade do consentimento do Art. 11, I da LGPD. | Atualizar o texto do termo em `cadastro/page.tsx` para explicitar a finalidade exclusivamente eclesiástica/interna (Art. 11, I e II) e registrar o texto/hash da versão aceita (`termsVersion`). | **P** |

---

### 4.2. Performance e Banco de Dados

| ID | Severidade | Local (`arquivo:linha`) | Problema | Impacto | Recomendação | Esforço |
| :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **PERF-01** | **Alta (ADIADO)** | `apps/web/src/app/api/cron/reminders/route.ts:110-172` e `apps/web/src/services/notifications/dispatcher.ts:80, 150` | **N+1 Queries + `sleep(1500)` sequencial no Cron de Lembretes**: para cada lembrete pendente, o loop chama sequencialmente `createConfirmationTokenWithAudit` (3 queries cada), `dispatcher.dispatch` (que faz `prisma.featureFlag.findMany()` a cada chamada na linha 80 e dorme `1500ms` após cada WhatsApp na linha 150) e `recordNotificationLog`. | Com 100 lembretes no dia, o cron executa >400 queries sequenciais e dorme >150 segundos, esgotando conexões e correndo alto risco de timeout na Vercel Hobby e falha parcial sem retomada. | 1) Carregar `featureFlags` e `churchSettings` **uma única vez** fora do loop;<br>2) Gerar tokens em lote (`createMany`);<br>3) Processar em lotes controlados (`chunk` de 25–50) com `export const maxDuration = 300;` na rota. | **M** |
| **PERF-02** | **Alta (ADIADO)** | `packages/db/src/transactions.ts:3823-3929` e `4475-4519` | **Transações interativas longas sem `timeout` configurado**: `batchImportMembersWithAudit` (até 1.000 linhas com múltiplos `findUnique`/`upsert` por linha) e `createBatchProgramsWithAudit` (até 100 programas com slots) rodam dentro de `prisma.$transaction(async (tx) => ...)` usando o timeout padrão de **5.000ms** do Prisma. | Importações de planilhas com >50 membros ou criação de programas anuais em banco serverless (Neon/Supabase) abortam com erro `P2028 (Transaction API error: Transaction already closed)`. | Pré-carregar usuários existentes com `findMany({ where: { email: { in: emails } } })`, usar operações em lote (`createMany`) e definir `{ maxWait: 10000, timeout: 30000 }` no `$transaction`. | **M** |
| **PERF-04** | **Média** | `packages/db/src/audit.ts:352-365, 568` | Em `getScheduleHistory`, a consulta busca fixamente `take: 300` assignments e `take: 500` auditLogs no banco, monta todos os eventos em memória e só ao final aplica `events.slice(skip, skip + limit)`. | A paginação para de funcionar após o 300º registro e transfere centenas de linhas desnecessárias do PostgreSQL a cada abertura da página `/historico`. | Aplicar paginação diretamente na query do Prisma (`skip`, `take`) com `count` separado. | **M** |
| **PERF-06** | **Média** | `apps/web/src/app/layout.tsx:16-84` | O `RootLayout` executa em **toda** navegação SSR: `getSession()` (1 query `User` + `DepartmentMember` + `PastorChurch`), `getActiveChurchContext()` (1 a 2 queries `Church`) e 3 `count()` paralelos (`user.count`, `programSlot.count` com filtro relacional `assignments: { none: ... }`, `assignment.count`). | 5 a 6 queries no banco a cada transição de página, aumentando a latência (TTFB/LCP) especialmente em conexões móveis e consumindo CU-hours do banco gratuito. | Unificar o carregamento de igreja no contexto da sessão e cachear os contadores da barra de navegação por 30–60s com `unstable_cache` / `revalidateTag`. | **M** |
| **PERF-07** | **Baixa** | `apps/web/package.json` | Os arquivos mortos do Supabase já saíram, mas `@supabase/ssr` e `@supabase/supabase-js` continuam como dependências sem uso. (`xlsx` já foi removido, ver ARCH-08.) | Tempo de instalação e superfície de dependência sem benefício. | Remover os dois pacotes de `apps/web/package.json` e atualizar o lockfile. | **P** |

---

### 4.3. DevOps e Infraestrutura

| ID | Severidade | Local (`arquivo:linha`) | Problema | Impacto | Recomendação | Esforço |
| :---: | :---: | :--- | :--- | :--- | :--- | :---: |

---

### 4.4. Qualidade de Código e Arquitetura

| ID | Severidade | Local (`arquivo:linha`) | Problema | Impacto | Recomendação | Esforço |
| :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ARCH-01 / ARCH-05** | **Alta** | `packages/db/src/transactions.ts` (`assignMemberWithLock`, `applyAutoScheduleWithLock`, `respondSwapRequestWithAudit`, `approveSwapRequestWithLock`, `declineWithAutoSubstitution`), `transactions/programs.ts` (`adjustAndApproveScheduleAssignmentWithAudit`), `transactions/helpers.ts` e `schema.prisma` (`Assignment`) | **Invariantes sem portão único nem constraint** (`ADR-004`). `acquireUserLock` já existe nos 6 pontos de escrita e a substituição automática já usa `findAndAssignSubstituteInternal` nos 3 fluxos (link de confirmação, saída de departamento e desmarcação). Falta: a verificação é repetida e pode divergir entre pontos (`assignMemberWithLock`, a auto-escala e o ajuste chamam `findConflictingAssignment` e `wouldExceedDailyLimit` em linha; as trocas usam `validateSwapTargetCandidateInTx`; a substituição usa `findBestSubstituteCandidate`, que chama `checkEligibility` no domínio); não há `@@unique([slotId, userId])`; e nenhum ponto passa por um único portão de escrita. | Duas requisições em paralelo ainda podem duplicar o mesmo usuário no mesmo slot, e um ponto novo pode esquecer a verificação. | **Executar nesta ordem**: 1) lock + `checkEligibility` (incluindo `PENDING_APPROVAL`) nos 6 pontos de escrita, com teste `Promise.all` no Postgres; 2) dedupe dos pares `(slotId, userId)` já existentes (migration de limpeza); 3) migration com `@@unique([slotId, userId])` (ou índice único parcial para status ativos); 4) só então o helper único de escrita e de substituição `assertAndCreateAssignment(tx, slot, userId)`. Inverter a ordem faz a constraint falhar em dados duplicados ou fixa uma abstração antes de a verificação estar correta. | **M** |
| **ARCH-04** | **Média** | `packages/db/src/transactions.ts` (4.054 linhas; já existem `transactions/helpers.ts`, `programs.ts` e `churches.ts`) | **Violação severa de SRP (Single Responsibility Principle)**: um único arquivo concentra **4.054 linhas** e dezenas de casos de uso de 9 domínios diferentes (auth, tokens, membros, departamentos, programas, escalas, trocas, LGPD, relatórios). | Dificulta manutenção, revisão de código, testes isolados e aumenta risco de regressões acidentais (como as divergências encontradas entre os 3 fluxos de substituição automática). | Dividir `packages/db/src/transactions.ts` em módulos coesos: `scheduling.tx.ts`, `substitution.tx.ts`, `swap.tx.ts`, `auth-tokens.tx.ts`, `member.tx.ts`, `department.tx.ts`, `program.tx.ts`, `church.tx.ts` e `reports.tx.ts`, reexportando em `index.ts`. | **M** |
| **ARCH-06** | **Média** | `apps/web/src/app/**/page.tsx` e `apps/web/src/app/api/**/route.ts` | **Acoplamento direto ao Prisma (`prisma.*`) nas rotas e páginas de `apps/web`**: embora os canais de notificação estejam bem isolados atrás de `NotificationChannelAdapter` e `WhatsAppProvider`, o banco de dados **não** está atrás de interfaces de repositório; páginas e API routes importam `prisma` diretamente de `@revezo/db` em dezenas de arquivos. | Viola a restrição arquitetural *"Banco e canais de envio devem ficar atrás de interfaces, para trocar de provedor sem reescrever"*. Trocar o Prisma exigiria reescrever dezenas de páginas e rotas em `apps/web`. | Encapsular as leituras restantes de `apps/web` em serviços/repositórios exportados por `@revezo/db` (proibindo import direto de `prisma` em `apps/web/src/app/**`). | **G** |
| **ARCH-07** | **Média** | `packages/db/src/transactions.ts`, `packages/db/src/audit.ts`, `packages/domain/src/authz/scope.ts`, `apps/web/src/app/perfil/PerfilClient.tsx` | **Uso generalizado de `any` e `as any`** (53 ocorrências de `: any`, `as any` e `any[]` em `packages` e `apps/web/src` fora de testes em 10/12/2026; ex.: `scope.ts:100,141,173,218`, `audit.ts:144,321,341`, `transactions.ts:1596,2162,3209,3366,3857,4299`, `PerfilClient.tsx:142,156`, `ProgramasClient.tsx:190,216,800`). | Anula as garantias do `strict: true` em filtros de escopo de segurança (`scope.ts`) e queries do Prisma, violando `.agent/rules/02-codigo.md`. | Substituir `Record<string, any>` por tipos gerados do Prisma (`Prisma.UserWhereInput`, `Prisma.AssignmentWhereInput`, `Prisma.InputJsonValue`) e interfaces explícitas nos Client Components. | **M** |

### 4.5. UI/UX, Acessibilidade Mobile (WCAG) e Fuso Horário

| ID | Severidade | Local (`arquivo:linha`) | Problema | Impacto | Recomendação | Esforço |
| :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **UX-03** | **Média** | `MinhaEscalaClient.tsx`, `TrocasClient.tsx`, `ProgramasClient.tsx`, `CalendarMonthView.tsx` e outros Client Components | Parte das chamadas `toLocaleDateString/TimeString('pt-BR')` já passa `timeZone: 'America/Sao_Paulo'` (por exemplo em `MinhaEscalaClient.tsx`), mas uma contagem por `grep` em 10/12 ainda acha 48 chamadas, com `timeZone` na vizinhança de só 17. **Reverificar cada uma** antes de fechar. | Hydration mismatch e horário errado fora do fuso de Brasília. | Padronizar `timeZone: 'America/Sao_Paulo'` ou `formatScheduleDateTimePtBr` de `@revezo/domain`. | **P** |
---

## 5. Prática pendente com exemplo (portão único de escrita em `Assignment`)

- **Princípio**: *Aggregate Invariants & Pessimistic Locking (`ADR-004`)*. Conflito de horário e limite diário devem ser um portão único e intransponível, com lock por usuário e, no fim, uma constraint de banco.
- **Estado**: o lock existe nos 6 pontos de escrita e a substituição já usa um helper único; falta o portão de elegibilidade único e a constraint (item ARCH-01/05, que fixa a ordem).
- **Forma-alvo do helper** (só depois de os 6 pontos estarem verificados e a constraint criada):
```ts
export async function assertAndCreateAssignment(tx, slot, userId, status) {
  await acquireUserLock(tx, userId); // pg_advisory_xact_lock(hashtext(userId))
  const candidate = await loadCandidateForEligibility(tx, userId); // inclui PENDING_APPROVAL
  const eligibility = checkEligibility(candidate, toSlotRequirement(slot));
  if (!eligibility.eligible) throw new Error(eligibility.messagePtBr);
  return tx.assignment.create({ data: { slotId: slot.id, userId, status } });
}
```

---

## 6. Plano de Ação Priorizado (estado em 10/12/2026)

Os quick wins da primeira versão do plano estão no bloco "Resolvido". O que segue aberto:

### Fase 1: Curto prazo (itens pequenos e independentes)
1. **[SEC-07, restante]** `lastActiveAt` por request e invalidação de sessão web após reset de senha (`passwordChangedAt` ou `sessionVersion`).
2. **[SEC-02, resíduo]** Tornar `actorId` obrigatório em `confirmAssignmentWithAudit`, `declineAssignmentWithAudit` e `declineWithAutoSubstitution` (hoje a guarda é `if (actorId && ...)`).
3. **[OPS-01, resíduo]** Trocar o fallback `NEXTAUTH_URL` por `NEXT_PUBLIC_APP_URL` em `swap-and-sub-notifications.ts`.
4. **[PERF-07]** Remover `@supabase/ssr` e `@supabase/supabase-js` de `apps/web/package.json`.
5. **[UX-03]** Reverificar e padronizar `timeZone: 'America/Sao_Paulo'` nas formatações de data dos Client Components.
6. **[SEC-12]** CSP sem `'unsafe-inline'` em `script-src` (nonce por requisição); avaliar o custo com o Next 16 antes.
7. **[SEC-13]** Conferir o texto do termo de cadastro quanto ao consentimento específico para dado sensível religioso (`termsVersion` já existe no `User`).

### Fase 2: Médio prazo (consistência transacional e dados)
1. **[ARCH-01 / ARCH-05]** Na ordem: lock + `checkEligibility` nos 6 pontos de escrita; dedupe de `(slotId, userId)`; `@@unique([slotId, userId])`; helper único de escrita e de substituição. Cobrir com teste `Promise.all` no Postgres do CI.
2. **[Re-cifragem em produção]** Executar `reencrypt:fields` em produção, confirmar zero registros legados e remover o fallback de leitura com `AUTH_SECRET` (ver `docs/security/field-encryption-key.md`).
3. **[PERF-04]** Paginar `getScheduleHistory` no banco (`skip` e `take` com `count`) em vez de `slice` em memória.
4. **[PERF-06]** Cachear contadores do `RootLayout` por 30 a 60 s depois de ter linha de base (Q-10).

### Fase 3: Longo prazo (arquitetura e qualidade)
1. **[ARCH-04]** Fatiar `transactions.ts` por domínio, reexportando em `index.ts`, no padrão de `transactions/programs.ts` e `transactions/churches.ts`.
2. **[ARCH-07]** Reduzir `any` e `as any` de forma incremental (regra de lint por pacote, começando por `scope.ts` e `packages/db`); hoje `lint` é só `tsc --noEmit`, sem ESLint.
3. **[ARCH-06]** Encapsular leituras de `apps/web` em serviços de `@revezo/db` (esforço grande, sem urgência).
4. **[UX-06, resíduo]** Fatiar `MembrosClient`, `PerfilClient` e `ProgramasClient`.
5. **[Q-19]** Monitoramento de falha do cron de lembretes e limpeza de reservas órfãs (`dedupeKey` com `success=false`).

### Adiado
PERF-01, PERF-02, ampliação do Stryker e `cap migrate` do Capacitor (ver bloco "Adiado" acima).

---

## 7. Limitações da Análise (Itens "Não Verificados")

Em conformidade com as regras do modo de trabalho (análise estritamente **somente leitura** e sem invenção de problemas):

1. **Valores das variáveis de ambiente de produção e GitHub Secrets (`não verificado`)**: Por respeito estrito à Regra 18 (`.agent/rules/18-seg-agente-ia.md`), nenhum arquivo `.env`, `.env.local` ou `.env.test` foi lido, e não há acesso às configurações remotas da Vercel ou do GitHub Secrets.
2. **Execução dinâmica da suíte de testes, mutação e banco ao vivo (`não verificado`)**: Como a auditoria foi conduzida em modo somente leitura sem iniciar containers Docker ou processos de build/teste que alterem artefatos locais, a validação foi feita por inspeção estática integral do código-fonte e dos 39 arquivos de teste.
3. **Métricas de campo de Core Web Vitals (LCP, INP, CLS em dispositivos reais) e planos contratados na nuvem (`não verificado`)**: Não há telemetria de produção anexada ao repositório; a análise de performance baseou-se na estrutura dos componentes React/Next.js, tamanho das dependências, queries Prisma e limites oficiais documentados dos provedores.

## Histórico de atualizações

- **2026-12-09**: `acquireUserLock` (`pg_advisory_xact_lock`) passou a ser chamado nos fluxos de escrita; a análise original (16/10) dizia que não havia lock.
- **2026-12-10**: Q-13, Q-16, Q-17 e Q-18 resolvidas (ADR-023). Ainda abertas: execução da re-cifragem em produção, remoção do fallback de leitura com `AUTH_SECRET`, Q-12, Q-14, Q-19 e o `cap migrate` dos projetos nativos do Capacitor.
- **2026-12-10 (revisão)**: documento reorganizado com bloco "Resolvido" verificado no código, itens adiados e mapa Q-nn para IDs.


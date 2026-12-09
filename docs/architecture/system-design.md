# Desenho do sistema — Revezo

**Status:** Em vigor | **Última revisão:** 2026-12-09 | **Escopo:** arquitetura em execução hoje; o que ainda não existe aparece como **planejado**.

Convenção: **implementado** = existe no código; **planejado** = decidido ou desejado, mas sem código em produção.

## Visão geral

```text
Navegador/PWA ──► Next.js (App Router)
                    ├─ Route Handlers REST: apps/web/src/app/api/** (principal), /api/v1/health
                    ├─ Server Actions (uso pontual em páginas, ex.: apps/web/src/app/page.tsx)
                    │
                    ├─ packages/domain/src   regras puras (escala, conflito, substituição, lembretes, rate limit)
                    ├─ packages/db/src       Prisma + transações (assignMemberWithLock, acquireUserLock)
                    └─ apps/web/src/services/notifications   dispatcher + canais plugáveis
                              │
                              └─► PostgreSQL (Prisma)

Agendadores (HTTP com CRON_SECRET) ──► /api/cron/reminders  (lembretes D-7, D-2, D-1 e alerta de vaga aberta)
                                   └─► /api/cron/keepalive  (SELECT 1 anti-hibernação, ADR-014)

Canais (ordem de tentativa no dispatcher): preferido ─► e-mail ─► push ─► WhatsApp
SMS: stub, sempre falha (planejado)
```

## Componentes

- **Web/PWA**: Server Components por padrão e Client Components só para interação (calendário, formulários). Manifest e service worker para instalação e push. Empacotamento mobile via Capacitor: ver [ADR-015](../adr/ADR-015-empacotamento-mobile-capacitor.md).
- **API (REST)**: a camada de backend é composta por Route Handlers em `apps/web/src/app/api/**` (auth, escalas, trocas, programas, membros, igrejas, push, calendário ICS, cron, webhooks, upload, `v1/health`). Server Actions existem apenas em poucas páginas (por exemplo `app/page.tsx` e `app/minha-escala/page.tsx`); não são o contrato principal da aplicação. Validação de entrada com Zod (`packages/contracts`).
- **Domínio** (`packages/domain/src`): funções puras de elegibilidade, conflito, limite diário (`MAX_DAILY_ASSIGNMENTS = 2`), ranking, substituição, cálculo de lembretes, criptografia de campos, `HybridRateLimiter` e autorização (`can()`). Ver skill `motor-de-escala`.
- **Persistência** (`packages/db`): PostgreSQL gratuito gerenciado (Neon ou Supabase, [ADR-002](../adr/ADR-002-banco-e-hospedagem.md)) acessado só via Prisma. Atribuições e trocas passam por transações com lock (ver "Concorrência").
- **Isolamento entre igrejas**: feito na aplicação, pelo filtro `churchId` nas consultas e pelas verificações de escopo em `can()` e nas transações ([ADR-016](../adr/ADR-016-hierarquia-eclesiastica-e-multi-igreja.md)). **Não há Row Level Security (RLS) no banco**; RLS é um reforço **planejado** (citado como evolução no ADR-005). Por isso, toda consulta nova deve filtrar por `churchId`.
- **Rate limit**: `HybridRateLimiter` (`packages/domain/src/auth/rate-limiter.ts`) usa Upstash Redis (REST) quando `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` estão definidos e cai para memória local do processo caso contrário. Sem Redis, o limite é por instância serverless, não global. É usado na autenticação (`auth-service.ts`), recuperação e redefinição de senha, confirmação por link, upload e no limite diário de notificações por usuário (10 por dia por padrão, configurável no dispatcher).
- **Jobs**: ver "Lembretes e agendadores".
- **Arquivos (fotos e logos)**: **implementado** apenas o pipeline de validação em `POST /api/upload` (sessão ativa, rate limit de 10 uploads por hora, 2 MB, validação por magic bytes, SVG proibido, remoção de EXIF em JPEG, nome gerado no servidor, trilha de auditoria). **Não há armazenamento de objetos nem URL assinada**: a rota devolve uma URL simulada (`/uploads/<nome>`) e **não persiste o arquivo**. Armazenamento de objetos gratuito com URL assinada é **planejado**. Enquanto isso, o `threat-model.md` (T13) trata fotos como URLs HTTPS validadas por Zod; a rota de upload é um passo preparatório.

## Estrutura do código (monorepo pnpm)

| Caminho | Conteúdo |
| --- | --- |
| `apps/web` | Next.js (App Router), PWA, Route Handlers, `src/services/notifications` |
| `packages/domain` | regras puras de escala, autenticação (scrypt, tokens, rate limit) e autorização |
| `packages/contracts` | schemas Zod e tipos da API |
| `packages/db` | schema Prisma, migrations e transações (`src/transactions.ts`, `src/transactions/*`) |

Caminhos citados neste documento são relativos à raiz do repositório. Fronteiras de pacotes e cache de build: [monorepo-architecture.md](monorepo-architecture.md) e [ADR-019](../adr/ADR-019-orquestracao-monorepo-turborepo-e-invariantes-de-fronteira.md).

## Segurança na arquitetura

Camadas: borda (HTTPS, cabeçalhos, rate limit) → aplicação (validação Zod, `can()`, sessão) → dados (privilégio mínimo, TLS, campos sensíveis criptografados na aplicação) → operação (segredos, CI, backups, auditoria). Senhas usam scrypt ([ADR-009](../adr/ADR-009-algoritmo-senha-scrypt.md)). Detalhes e mapa de ameaças em [threat-model.md](../security/threat-model.md).

## Fluxos críticos

1. **Atribuir**: valida permissão e escopo de igreja → adquire lock do usuário na transação → verifica indisponibilidade, dias preferidos, conflito de horário e limite diário → cria `Assignment` → notifica. Escalas criadas em programas que exigem aprovação nascem como `PENDING_APPROVAL` e só viram ativas após aprovação ([ADR-018](../adr/ADR-018-programas-recorrentes-calendario-e-aprovacao-escalas.md)); esse status conta como escala ativa nas checagens de conflito e limite.
2. **Desmarcar**: marca a escala como recusada (auditoria) → se a feature flag `auto_substitution` estiver ativa, busca o melhor substituto elegível (ranking com histórico e rodízio) e cria novo `Assignment`, notificando substituto e gestores; se a flag estiver desligada, a vaga fica aberta sem substituição. Quando não há candidato, o alerta imediato de vaga aberta aos gestores (`notifyManagerOpenSlot`) está **implementado no fluxo do link de confirmação** (`/api/confirmar/[token]`); nos demais pontos de desmarcação o resultado é registrado em auditoria (`AUTO_SUBSTITUTION_NO_CANDIDATE`). Em qualquer caso, a vaga que continuar aberta dentro de 168 h do início é avisada aos gestores pelo cron diário (seção Lembretes e agendadores). Regras em [ADR-012](../adr/ADR-012-trocas-e-substituicao-automatica.md).
3. **Troca (`SwapRequest`)**: solicitante propõe, o alvo responde, o gestor aprova quando exigido; a validação de conflito é refeita dentro da transação com lock dos dois usuários ([ADR-012](../adr/ADR-012-trocas-e-substituicao-automatica.md)).
4. **Lembrete**: ver a seção seguinte.

## Concorrência e consistência da escala

- Atribuições concorrentes são serializadas por **`pg_advisory_xact_lock(hashtext(userId))`**, adquirido por `acquireUserLock` (`packages/db/src/transactions/helpers.ts`). `assignMemberWithLock` (`packages/db/src/transactions.ts`) adquire o lock e **repete a checagem de elegibilidade dentro da transação**. O mesmo lock é usado em troca, substituição automática e aplicação de escalas geradas.
- O advisory lock **transacional** (`_xact_`) é liberado no fim da transação, o que o torna compatível com pooler em modo transação. Locks de sessão (`pg_advisory_lock`) não são adequados com esse pooler. Operações que exigem sessão (como `pg_dump`) usam `DIRECT_URL`, conexão direta ([ADR-014](../adr/ADR-014-backup-e-resiliencia-banco.md)).
- O helper só ignora o lock quando o cliente transacional não expõe `$executeRaw` (mocks parciais em testes unitários).
- O teste de concorrência está em `packages/domain/test/concurrency.test.ts` ([ADR-004](../adr/ADR-004-consistencia-da-escala.md)).

## Lembretes e agendadores

- **Rota**: `/api/cron/reminders` (aceita GET e POST), protegida por `CRON_SECRET` com comparação em tempo constante e falha fechada em produção.
- **Janelas de seleção** (`packages/domain/src/notifications/reminder-calculator.ts`), medidas pela diferença entre o início do slot e o momento da execução:
  - D-7: de 168 h (inclusive) a 192 h (exclusive) antes;
  - D-2: de 48 h a 72 h antes;
  - D-1: de 24 h a 48 h antes.
- **Escopo**: considera escalas `PENDING` e `CONFIRMED` com início nos próximos 9 dias; escalas recusadas ou substituídas não geram lembrete.
- **Alerta de vaga aberta (`OPEN_SLOT`)**: na mesma execução, a rota avisa os gestores do departamento sobre vagas abertas. Vaga aberta é o slot futuro com menos escalas ativas (`PENDING` ou `CONFIRMED`) que `requiredCount`, a mesma definição do painel de vagas abertas. A janela é de até 168 h antes do início (`OPEN_SLOT_ALERT_WINDOW_HOURS`). Cada par (slot, gestor) é avisado **uma única vez**. Só recebem gestores `MANAGER` ativos do departamento e da mesma igreja (`churchId`) do departamento; slot de departamento sem igreja é ignorado. Opt-out por canal e feature flags valem como em qualquer envio. A regra é pura e fica em `packages/domain/src/notifications/open-slot-alert.ts`; a rota apenas consulta o banco e despacha. Falha nesta etapa não derruba os lembretes. O aviso imediato da desmarcação (`notifyManagerOpenSlot`, no link de confirmação) continua existindo e é independente.
- **Idempotência (no banco, [ADR-022](../adr/ADR-022-idempotencia-de-notificacoes-no-banco.md))**: `NotificationLog.dedupeKey` é `UNIQUE` e nulo nas demais linhas. Antes de enviar por qualquer canal, o dispatcher **reserva** a chave (`reminder:<tipo>:<escalaId>` ou `open-slot:<slotId>:<gestorId>`) com um `INSERT`; quem perde a corrida recebe P2002 e não envia (`duplicate: true`). Envio bem-sucedido promove a mesma linha para `success = true`; se todos os canais falham (ou o canal lança exceção), a reserva é apagada e a próxima execução tenta de novo. Tentativas com falha continuam registradas em linhas próprias sem chave. `identifyPendingReminders` segue como pré-filtro barato. Efeito: no máximo **um** envio bem-sucedido por chave, mesmo com execuções concorrentes. Limite residual: se o processo cair depois de reservar e antes de concluir, a reserva órfã bloqueia reenvio (no máximo uma vez, nunca duas); ela é visível como linha com `dedupeKey` e `success = false`.
- **Agendadores** (dois, com a mesma rota; ambos devem ser mantidos):
  1. Vercel Cron, definido em `apps/web/vercel.json`: `/api/cron/reminders` às 11:00 UTC (08:00 em Brasília) e `/api/cron/keepalive` às 06:00 UTC.
  2. GitHub Actions, `.github/workflows/cron-reminders.yml`: dispara a mesma rota às 11:30 UTC (08:30 em Brasília), como reserva se o Vercel Cron falhar. Com a idempotência no banco, a segunda execução (ou uma sobreposição) não duplica envios.
- **Ordem de canais** (`apps/web/src/services/notifications/dispatcher.ts`): canal preferido do voluntário, depois e-mail, push e WhatsApp, respeitando opt-out por canal e feature flags (`whatsapp_enabled`, padrão ligada; `sms_enabled`, padrão desligada). Cada tentativa gera `NotificationLog`. Há limite diário de notificações por usuário.
- **Anti-bloqueio**: pausa de 1,5 s após cada envio bem-sucedido por WhatsApp.

## Canais de notificação

| Canal | Situação | Observações |
| --- | --- | --- |
| E-mail | implementado | envio via API do Resend (`RESEND_API_KEY`) |
| Web Push | implementado | VAPID ([ADR-013](../adr/ADR-013-web-push-vapid.md)); inscrições em `PushSubscription` |
| WhatsApp | implementado, **não oficial por padrão** | adaptador com provedores `zapi`, `evolution` e `meta-cloud` (selecionados por `WHATSAPP_PROVIDER`) e um simulador; ver riscos abaixo ([ADR-003](../adr/ADR-003-whatsapp-adaptador.md)) |
| SMS | **planejado** | existe o canal e a flag `sms_enabled` (padrão desligada), mas o código atual sempre devolve falha (stub); fora do escopo do produto hoje, para manter custo zero |

**WhatsApp não oficial**: os provedores `zapi` e `evolution` dependem de um serviço externo à aplicação (`EVOLUTION_API_URL` ou instância Z-API), que **não aparece no diagrama** e adiciona um componente a operar e um possível custo. Há risco de bloqueio do número pelo WhatsApp, mitigado pela pausa entre envios, pelo limite diário por usuário e pelo fallback para e-mail e push. O provedor `meta-cloud` usa a API oficial. A escolha e os custos de cada provedor estão **a definir**.

## Escala e confiabilidade

Porte esperado: dezenas a poucas centenas de usuários, atendidos por uma instância Next.js e um Postgres pequenos. Não há metas numéricas de desempenho ou disponibilidade definidas (**a definir**).

Mapa de riscos para decisões:

| Risco | Mitigação atual | Referência |
| --- | --- | --- |
| Limites e pausa de planos gratuitos do banco | rota `/api/cron/keepalive`; backup diário criptografado | [ADR-002](../adr/ADR-002-banco-e-hospedagem.md), [ADR-014](../adr/ADR-014-backup-e-resiliencia-banco.md) |
| Bloqueio de número no WhatsApp não oficial | adaptador com provedor trocável, pausas, fallback | [ADR-003](../adr/ADR-003-whatsapp-adaptador.md) |
| Corrida entre atribuições simultâneas | advisory lock por usuário e checagem repetida na transação | [ADR-004](../adr/ADR-004-consistencia-da-escala.md) |
| Lembrete duplicado ou perdido | `dedupeKey` única com reserva antes do envio; dois agendadores redundantes | [ADR-010](../adr/ADR-010-notificacoes-multicanal-idempotencia.md), [ADR-022](../adr/ADR-022-idempotencia-de-notificacoes-no-banco.md) |
| Vazamento entre igrejas | filtro `churchId` e `can()`; sem RLS | [ADR-016](../adr/ADR-016-hierarquia-eclesiastica-e-multi-igreja.md), [ADR-005](../adr/ADR-005-seguranca-por-camadas.md) |

## O que revisitar ao crescer

Nenhum gatilho numérico foi definido (**a definir**: número de usuários, volume de notificações ou latência que motive cada item). Candidatos:

- fila de jobs dedicada em vez de cron HTTP;
- API oficial do WhatsApp como canal principal;
- cache de agenda;
- particionamento de `NotificationLog` e restrição de unicidade por (escala, tipo);
- RLS no PostgreSQL;
- armazenamento de objetos com URL assinada para fotos.

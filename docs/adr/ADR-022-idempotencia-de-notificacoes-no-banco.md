# ADR-022: Idempotência de notificações garantida no banco (reserva por `dedupeKey`)

**Status:** Aceita | **Data:** 2026-12-09 | **Complementa:** ADR-010

## Contexto
A ADR-010 exige no máximo um lembrete bem-sucedido por (escala, tipo). A garantia existia só em memória: `identifyPendingReminders` filtra pares com `NotificationLog.success = true`. A revisão EGM apontou dois riscos reais:

1. **Concorrência:** duas execuções do cron simultâneas leem o mesmo histórico e ambas enviam. Isso é plausível porque dois agendadores chamam a rota (Vercel Cron às 11:00 UTC e GitHub Actions às 11:30 UTC).
2. **Queda entre envio e registro:** se o processo cai depois de enviar e antes de gravar o log, a próxima execução não sabe que houve envio.

Além disso, o novo alerta `OPEN_SLOT` para gestores precisa da mesma garantia e não tem `assignmentId`.

## Alternativas avaliadas
- **`@@unique([assignmentId, kind])` simples:** inviável. Tentativas com falha (`success = false`) e tentativas por vários canais geram várias linhas legítimas por par, e `SUBSTITUTION` notifica vários destinatários por escala.
- **Índice único parcial `WHERE success = true` (SQL à mão):** cobre a corrida só no momento de **registrar**, depois que o envio já saiu; não evita a duplicidade, apenas a detecta. Também exigiria SQL fora do Prisma (risco de drift) e não serve ao `OPEN_SLOT` sem nova coluna.
- **Reserva antes de enviar com chave única (escolhida):** cobre os dois riscos com um `INSERT` atômico antes do envio.

## Decisão
1. Nova coluna `NotificationLog.dedupeKey TEXT NULL` com `UNIQUE` (índice comum; no PostgreSQL vários `NULL` não colidem).
2. Chaves: `reminder:<D7|D2|D1>:<assignmentId>` e `open-slot:<slotId>:<gestorUserId>` (funções puras no domínio).
3. O `NotificationDispatcher`, quando recebe `dedupeKey`, **reserva** a chave (`INSERT` com `success = false`) antes de qualquer canal. Violação de unicidade (P2002) significa que outro processo já detém a chave: não envia e devolve `duplicate: true`.
4. Envio bem-sucedido: a linha reservada vira o registro do sucesso (`success = true`, canal real). Falha em todos os canais, opt-out total ou exceção: a reserva é apagada e a próxima execução tenta de novo. Falhas por canal continuam registradas em linhas próprias, sem chave.
5. Sem `dedupeKey` o comportamento anterior é mantido (por exemplo `SUBSTITUTION`).
6. Os dois agendadores permanecem. Ficam seguros por esta garantia; nenhum arquivo em `.github/**` ou `vercel.json` muda.

### Migration `20261201000000_notification_log_dedupe_key`
Escrita à mão, idempotente (`IF NOT EXISTS`), **sem apagar linhas**. Faz o backfill da chave apenas no envio bem-sucedido mais antigo de cada (`assignmentId`, `kind`) de D7/D2/D1; duplicatas históricas ficam com `dedupeKey` nulo como trilha de auditoria, então o índice único nunca falha por dados existentes.

## Consequências
- **Mais fácil:** corretude não depende de lock da aplicação nem de qual agendador rodou primeiro; novos tipos de notificação ganham idempotência só passando uma chave.
- **Trade-off aceito (no máximo uma vez):** se o processo cair depois de reservar e antes de concluir, a reserva órfã (linha com `dedupeKey` e `success = false`) impede o reenvio automático. Preferimos perder um lembrete a enviar duas vezes (spam, bloqueio de número no WhatsApp). Mitigação operacional: consultar essas linhas; para liberar, apagar a linha órfã.
- **Custo:** um `INSERT` extra por envio com chave. Um `DELETE` quando falha.
- **O que revisar:** se surgir necessidade de reentrega automática de órfãs, adicionar prazo de validade da reserva (aceitando o risco de duplicata após queda pós-envio).

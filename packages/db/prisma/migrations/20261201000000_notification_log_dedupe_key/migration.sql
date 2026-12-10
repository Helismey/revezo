-- Idempotência de notificações no banco (ADR-022).
-- Migration escrita à mão e idempotente. NÃO apaga nenhuma linha de NotificationLog.

-- AlterTable
ALTER TABLE "NotificationLog" ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;

-- Backfill seguro: apenas o envio bem-sucedido MAIS ANTIGO de cada (assignmentId, kind)
-- de lembretes (D7, D2, D1) recebe a chave. Duplicatas históricas permanecem como histórico
-- de auditoria com dedupeKey NULL (NULLs não colidem em índice único), então o índice abaixo
-- nunca falha por dados já existentes.
UPDATE "NotificationLog" AS n
SET "dedupeKey" = 'reminder:' || n."kind"::text || ':' || n."assignmentId"
FROM (
  SELECT DISTINCT ON ("assignmentId", "kind") "id"
  FROM "NotificationLog"
  WHERE "success" = true
    AND "assignmentId" IS NOT NULL
    AND "kind" IN ('D7', 'D2', 'D1')
  ORDER BY "assignmentId", "kind", "sentAt" ASC, "id" ASC
) AS first_success
WHERE n."id" = first_success."id"
  AND n."dedupeKey" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationLog_dedupeKey_key" ON "NotificationLog"("dedupeKey");

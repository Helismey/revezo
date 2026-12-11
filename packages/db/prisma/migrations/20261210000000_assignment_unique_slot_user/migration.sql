-- ADR-025: unicidade de Assignment por (slotId, userId).
-- Migration escrita à mão. A parte 1 remove duplicatas ANTES de criar o índice único, senão a
-- criação falharia em bancos que já têm duplicatas (corrida histórica, ver ADR-004/ADR-025).
--
-- Regra de qual linha manter em cada grupo (slotId, userId):
--   1. status ativo antes de inativo: CONFIRMED > PENDING > PENDING_APPROVAL > SUBSTITUTED > DECLINED;
--   2. empate: a mais antiga ("createdAt");
--   3. empate: menor "id".
-- Consulta de detecção (somente leitura): prisma/maintenance/detect-duplicate-assignments.sql.
--
-- ROLLBACK (ver ADR-025):
--   DROP INDEX IF EXISTS "Assignment_slotId_userId_key";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261210000000_assignment_unique_slot_user';
-- A parte 1 (remoção de duplicatas) NÃO é reversível por SQL: as linhas removidas ficam descritas
-- (sem dados pessoais) no AuditLog, ação ASSIGNMENT_DEDUPE_REMOVED. Faça backup antes (ADR-014).

-- 1. Mapa duplicata -> sobrevivente
CREATE TEMP TABLE "_assignment_dedupe_map" AS
WITH ranked AS (
  SELECT
    a."id",
    a."slotId",
    a."userId",
    ROW_NUMBER() OVER (
      PARTITION BY a."slotId", a."userId"
      ORDER BY
        CASE a."status"
          WHEN 'CONFIRMED' THEN 1
          WHEN 'PENDING' THEN 2
          WHEN 'PENDING_APPROVAL' THEN 3
          WHEN 'SUBSTITUTED' THEN 4
          ELSE 5
        END,
        a."createdAt" ASC,
        a."id" ASC
    ) AS rn
  FROM "Assignment" a
)
SELECT d."id" AS "dupId", k."id" AS "keepId"
FROM ranked d
JOIN ranked k
  ON k."slotId" = d."slotId" AND k."userId" = d."userId" AND k.rn = 1
WHERE d.rn > 1;

-- 2. Auditoria (append-only) do que será removido, sem texto livre nem dados pessoais
INSERT INTO "AuditLog" ("id", "churchId", "actorId", "action", "targetType", "targetId", "result", "meta")
SELECT
  'dedupe_' || md5(m."dupId"),
  d."churchId",
  'SYSTEM_MIGRATION',
  'ASSIGNMENT_DEDUPE_REMOVED',
  'Assignment',
  m."dupId",
  'SUCCESS',
  jsonb_build_object(
    'keptAssignmentId', m."keepId",
    'slotId', a."slotId",
    'userId', a."userId",
    'removedStatus', a."status",
    'removedCreatedAt', a."createdAt"
  )
FROM "_assignment_dedupe_map" m
JOIN "Assignment" a ON a."id" = m."dupId"
JOIN "ProgramSlot" ps ON ps."id" = a."slotId"
JOIN "Department" d ON d."id" = ps."departmentId";

-- 3. Reaponta vínculos para a linha sobrevivente
UPDATE "NotificationLog" n
SET "assignmentId" = m."keepId"
FROM "_assignment_dedupe_map" m
WHERE n."assignmentId" = m."dupId";

UPDATE "SwapRequest" s
SET "assignmentId" = m."keepId"
FROM "_assignment_dedupe_map" m
WHERE s."assignmentId" = m."dupId";

UPDATE "SwapRequest" s
SET "targetAssignmentId" = m."keepId"
FROM "_assignment_dedupe_map" m
WHERE s."targetAssignmentId" = m."dupId";

UPDATE "ActionToken" t
SET "refId" = m."keepId"
FROM "_assignment_dedupe_map" m
WHERE t."purpose" = 'CONFIRM_ASSIGNMENT' AND t."refId" = m."dupId";

UPDATE "Assignment" a
SET "replacedById" = m."keepId"
FROM "_assignment_dedupe_map" m
WHERE a."replacedById" = m."dupId";

-- 4. Remove as duplicatas
DELETE FROM "Assignment" a
USING "_assignment_dedupe_map" m
WHERE a."id" = m."dupId";

DROP TABLE "_assignment_dedupe_map";

-- 5. Constraint
-- CreateIndex
CREATE UNIQUE INDEX "Assignment_slotId_userId_key" ON "Assignment"("slotId", "userId");

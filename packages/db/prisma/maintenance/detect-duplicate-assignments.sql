-- Detecção de duplicatas de Assignment por (slotId, userId). ADR-025.
-- Somente leitura. Rode ANTES de aplicar a migration 20261210000000_assignment_unique_slot_user
-- para saber o que a deduplicação vai remover. Zero linhas = nada a remover.
--
-- Regra de qual linha MANTER em cada grupo (a mesma da migration):
--   1. status ativo antes de inativo, na ordem CONFIRMED > PENDING > PENDING_APPROVAL > SUBSTITUTED > DECLINED;
--   2. empate: a mais antiga ("createdAt" menor);
--   3. empate: menor "id" (estável).
-- A coluna keep = true marca a linha que sobrevive; as demais são removidas (com os vínculos
-- NotificationLog, SwapRequest, ActionToken e replacedById reapontados para a sobrevivente).

WITH ranked AS (
  SELECT
    a."id",
    a."slotId",
    a."userId",
    a."status",
    a."createdAt",
    COUNT(*) OVER (PARTITION BY a."slotId", a."userId") AS copies,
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
SELECT "slotId", "userId", "id", "status", "createdAt", (rn = 1) AS keep
FROM ranked
WHERE copies > 1
ORDER BY "slotId", "userId", rn;

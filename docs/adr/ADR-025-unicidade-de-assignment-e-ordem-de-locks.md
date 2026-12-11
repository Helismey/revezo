# ADR-025: Unicidade de Assignment por (vaga, pessoa) e ordem determinística de locks

**Status:** Aceita | **Data:** 2026-12-10 | **Complementa:** ADR-004, ADR-012

## Contexto
A ADR-004 exige validar conflito (sobreposição), limite de 2 escalas por dia (America/Sao_Paulo) e indisponibilidade dentro de transação com lock por usuário. Auditoria dos seis pontos que escrevem `Assignment` mostrou:

- Os seis já travam o usuário (`pg_advisory_xact_lock(hashtext(userId))`) e consideram `PENDING_APPROVAL` nas consultas de conflito (`assignMemberWithLock`, `applyAutoScheduleWithLock`, `adjustAndApproveScheduleAssignmentWithAudit`, `respondSwapRequestWithAudit`, `approveSwapRequestWithLock`, `declineWithAutoSubstitution`).
- **Locks eram adquiridos depois de ler o estado** na substituição automática (o candidato era escolhido com dados lidos antes do lock): duas desmarcações simultâneas podiam escolher o mesmo substituto.
- **Locks múltiplos sem ordem** (aprovação de troca: alvo, depois solicitante; lote de geração: na ordem do lote) permitem deadlock entre transações que travam `{A, B}` e `{B, A}`.
- Nada no banco impedia duas linhas para a mesma pessoa na mesma vaga.

## Decisão
1. **Ordem de locks:** toda transação que precisa de mais de um usuário usa `acquireUserLocks(tx, ids)`: ids sem repetição, ordenados lexicograficamente, adquiridos **antes** de qualquer leitura usada na validação e antes de escrever linhas de `Assignment` (ordem global: advisory locks de usuário, depois linhas). Casos: aprovação de troca (alvo e solicitante), lote de geração automática (todos os voluntários do lote), substituição automática (`lockSubstituteCandidates`: usuário original e todos os membros candidatos do departamento/função).
2. **Revalidação sob o lock:** aprovação de troca relê o status do pedido; desmarcação com substituição relê o status da escala; ajuste/aprovação usa `UPDATE ... WHERE status = 'PENDING_APPROVAL'` e falha se outra pessoa decidiu antes.
3. **Constraint:** `@@unique([slotId, userId])` em `Assignment` (qualquer status). Rede de segurança do banco; a regra de negócio continua sendo checada pelo domínio sob o lock.
4. **Reativação em vez de segunda linha:** reatribuir à mesma vaga quem recusou ou foi substituído (`DECLINED`/`SUBSTITUTED`) reativa a linha existente (`createOrReactivateAssignment`). O histórico da recusa fica na auditoria (`ASSIGNMENT_DECLINED`). Quem já recusou continua excluído da escolha de substituto da mesma vaga.
5. **Erro de domínio:** violação P2002 dessa constraint vira `AssignmentDuplicateError` (pt-BR, sem detalhe de banco). Em troca/ajuste que moveria a escala para quem já tem linha (inativa) na vaga, a operação falha com essa mensagem.
6. **Substituição automática:** continua um único helper transacional (`findAndAssignSubstituteInternal`): ranking com `statsMap` por `slot.startsAt` dos últimos 60 dias, só dos membros do departamento; original vira `SUBSTITUTED` quando há substituto, `DECLINED` quando não há; notificações ao substituto e aos gestores ficam na camada web e não mudam.

## Migration `20261210000000_assignment_unique_slot_user`
Escrita à mão. Antes de criar o índice remove duplicatas existentes.

**Detecção (somente leitura):** `packages/db/prisma/maintenance/detect-duplicate-assignments.sql`. Rode antes em produção e guarde o resultado.

**Regra de qual linha manter**, por grupo `(slotId, userId)`:
1. status ativo antes de inativo: `CONFIRMED` > `PENDING` > `PENDING_APPROVAL` > `SUBSTITUTED` > `DECLINED`;
2. empate: a mais antiga (`createdAt`);
3. empate: menor `id`.

As demais são apagadas. Antes, `NotificationLog`, `SwapRequest` (`assignmentId` e `targetAssignmentId`), `ActionToken` de confirmação (`refId`) e `Assignment.replacedById` são reapontados para a sobrevivente, e cada remoção gera `AuditLog` `ASSIGNMENT_DEDUPE_REMOVED` (ids, status e datas; sem texto livre nem dados pessoais).

## Rollback
- Estrutural: `DROP INDEX "Assignment_slotId_userId_key";` e `DELETE FROM "_prisma_migrations" WHERE migration_name = '20261210000000_assignment_unique_slot_user';`. Reverter o código também (o código novo tolera a ausência do índice, só perde a rede de segurança).
- Dados: a remoção de duplicatas **não** é reversível por SQL. Faça backup antes (ADR-014); as linhas removidas ficam descritas no `AuditLog`, e o backup é a única fonte completa.

## Consequências
- **Mais fácil:** conflito, limite diário e unicidade valem mesmo com gestores, trocas e desmarcações simultâneos; nenhuma pessoa duplicada na mesma vaga.
- **Custo:** a substituição trava todos os candidatos do departamento (poucas dezenas, por transação curta), serializando substituições concorrentes do mesmo departamento. Aceitável na escala de uma igreja; revisar se a carga crescer muito.
- **Risco residual:** `hashtext` pode colidir entre usuários diferentes (apenas serializa mais). A ordenação é por id, não por hash; um ciclo exigiria colisões cruzadas simultâneas, improvável. Os fluxos de confirmação por link e de remoção de membro atualizam a linha original antes de entrar no helper (ordem "linha, depois lock"); um deadlock nesses fluxos seria detectado pelo PostgreSQL e resultaria em erro/retentativa, nunca em dado inconsistente.
- **Mudança de comportamento:** quem recusou uma vaga e é reatribuído a ela volta como `PENDING` na mesma linha (antes criava outra linha).

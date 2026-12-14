# Dívida técnica

Prioridade = (Impacto + Risco) x (6 - Esforço). Escalas de 1 a 5.

Itens resolvidos saem desta tabela; o histórico fica no git e nos ADRs (ADR-003 WhatsApp multi-provedor, ADR-014 backup e keepalive). A numeração não é reaproveitada: o item 1 (`@@unique([slotId, userId])` em `Assignment`) saiu porque a constraint já existe (`packages/db/prisma/schema.prisma:305`, migration `20261210000000_assignment_unique_slot_user`). A auditoria detalhada, com o bloco "Resolvido", está em `docs/analise-projeto.md`.

| # | Item | Categoria | Impacto | Risco | Esforço | Prioridade | Plano |
|---|---|---|---|---|---|---|---|
| 2 | Re-cifragem em produção e remoção do fallback de leitura com `AUTH_SECRET` | Segurança / dados | 4 | 5 | 2 | 36 | Rodar `reencrypt:fields` com `FIELD_ENCRYPTION_KEY` definida, confirmar zero legado, remover o fallback (ADR-023, `docs/security/field-encryption-key.md`) |
| 3 | Cobertura de testes do motor | Testes | 4 | 4 | 2 | 32 | Testes obrigatórios desde a Fase 1; falta teste de concorrência com `Promise.all` no Postgres (hoje `concurrency.test.ts` simula o lock em memória) |
| 4 | Fatiar `packages/db/src/transactions.ts` (4.054 linhas) | Arquitetura | 3 | 3 | 4 | 12 | Dividir por domínio no padrão de `transactions/programs.ts` e `transactions/churches.ts`, reexportando em `index.ts` |
| 5 | Uso de `any` e `as any` (53 ocorrências fora de testes) | Qualidade | 3 | 3 | 3 | 18 | Regra de lint incremental por pacote (hoje `lint` é só `tsc --noEmit`, sem ESLint), começando por `packages/domain/src/authz/scope.ts` e `packages/db`; sem justificativa em comentário não entra (`.agent/rules/02-codigo.md`) |
| 6 | Postgres no e2e do Nightly | Testes / CI | 2 | 2 | 1 | 15 | Serviço `postgres:16-alpine`, `migrate deploy` e `db:seed` já estão em `.github/workflows/nightly.yml`; falta ampliar o smoke para cenários que exercitem o banco (escalar, desmarcar com substituição) e verificar a primeira execução noturna verde |

## Pendências de notificações (fluxos que a interface promete)

Itens abertos depois da entrega de `event-notifications.ts` e `swap-event-notifications.ts`:

- **Tipos em `NotificationLog.kind`**: o campo é o enum `ReminderKind` (D7, D2, D1, SUBSTITUTION, OPEN_SLOT) e não muda sem migration. Eventos novos usam SUBSTITUTION (avisos ao voluntário sobre a própria escala e trocas) ou OPEN_SLOT (avisos à liderança e de conta); o tipo real fica no prefixo da `dedupeKey`. Ao liberar migration, criar valores próprios (atribuição, aprovação, troca, aviso de liderança, conta) e migrar `EVENT_LOG_KIND`.
- **Rejeição de escala preliminar**: a escala é apagada na rejeição e não guarda quem a gerou; por isso ninguém é avisado. Precisa de decisão (guardar o gerador ou avisar Pastores/Anciãos da igreja).
- **Geração automática aplicada por gestor** (`aplicar-geracao`, status PENDING direto): os voluntários não recebem aviso individual. Decidir se reaproveita `notifyAssignmentScheduled` em lote.
- **Convite com validade longa**: o convite reaproveita o token de reset (30 minutos, regra 10). Se expirar, o e-mail orienta usar "Esqueci minha senha". Validade maior (ex.: 72 h) exige decisão sobre a regra 10 e um parâmetro de TTL em `requestPasswordResetToken`.
- **Opt-out de e-mail e recuperação de senha**: hoje quem tem opt-out de e-mail não recebe o link de redefinição. Decidir se e-mail de segurança de conta é exceção ao opt-out.
- **Configuração de e-mail**: o canal usa Resend (`RESEND_API_KEY`, `EMAIL_FROM` com domínio verificado, `APP_URL`). Sem a chave o canal só simula (log com e-mail mascarado), e em desenvolvimento o link de redefinição não aparece mais no terminal.
- **Envio assíncrono**: as rotas usam `after()` do Next; fora de escopo de requisição cai para promessa solta. Sem fila durável, uma falha de canal perde o aviso (a reserva é liberada, mas ninguém tenta de novo).

## Pendências da Central de Aprovações (U2)

- **Quem gerou a escala preliminar**: `Assignment` não registra o gerador, então não dá para sinalizar "Você gerou esta escala" (só "Você está nesta escala preliminar", quando o aprovador é o escalado). A sinalização de autoria de trocas (solicitante e alvo) já existe. Bloquear a autoaprovação continua sendo decisão de regra de negócio: o dono decidiu apenas sinalizar. Guardar o gerador exige migration e decisão (campo no `Assignment` ou entrada em auditoria consultável).
- **Aprovar escala sem confirmação**: aprovar uma única escala (e uma única troca) continua com 1 clique, como antes; só o lote e as rejeições pedem confirmação inline. Se a leitura de "aprovar escala é irreversível" for rígida, adicionar a confirmação custa +1 clique no fluxo (meta passaria de 2 para 3).
- **Cadastros sem igreja ativa**: `buildPendingRegistrationWhere` mantém o comportamento anterior (sem igreja ativa, quem não é admin vê todos os pendentes). Decidir se falha fechado como as trocas.
- **Escolha obrigatória de departamento**: o cadastro deixou de pré-selecionar o primeiro departamento da lista quando o aprovador tem mais de um (agora só sugere quando há exatamente um). Admin e ancião passam a escolher o departamento explicitamente (+1 clique por cadastro).
- **`/api/trocas`**: ainda devolve `paraAprovacao` (contrato mantido) e `/trocas` já não usa; a consulta roda a cada recarga da lista. Remover o campo exige combinar uma mudança de contrato.

## Pendências e decisões da rodada de fluxos (vagas, atribuição manual, geração automática)

- **Critério de "vaga aberta" na camada web**: `apps/web/src/lib/vagas-abertas.ts` é a fonte única (layout, home, `/escalas` e cron). Escala ativa = `PENDING` ou `CONFIRMED`; parte aberta = falta gente **ou** houve `DECLINED`. `getOpenSlotsWithSuggestions` (`packages/db/src/transactions.ts`, bloco `isOpen`) ainda repete o mesmo critério inline porque a transação ficou fora desta rodada; ao fatiar `transactions.ts` (item 4), importar ou espelhar o helper e cobrir com um teste que compare os dois. O cron alerta só quando falta gente (parte completa com desmarcação não tem a quem avisar).
- **Atribuição manual não aplica `checkEligibility` (decisão: manter)**: o select de `/escalas` lista todos os voluntários do departamento da parte e `assignSlot` valida conflito de horário, limite de 2 por dia, indisponibilidade e dia preferido, mas **não** exige a função da parte (a geração automática, a substituição e as trocas usam `checkEligibility`). Mantido de propósito: o gestor pode escalar alguém fora da função em caso de necessidade. Não filtrar o select por função nem endurecer o servidor sem decisão do responsável. O dia preferido já bloqueia no servidor e agora a opção também vem desabilitada na tela.
- **Geração automática pula propostas sem dizer o motivo**: `applyAutoScheduleWithLock` (`transactions.ts`, laço de `assignments`) ignora em silêncio a proposta que deixou de valer desde a prévia e devolve só `createdCount`. A rota `aplicar-geracao` passou a informar "N não aplicada(s)" (diferença entre pedido e criado), mas sem o motivo de cada uma. Para listar parte e motivo (conflito, limite diário, indisponibilidade, voluntário inativo) a transação precisa devolver `skipped: { slotId, userId, reason }[]`.
- **`next-env.d.ts`**: o arquivo é regravado pelo Next (`next dev` aponta para `.next/dev/types`, `next build` para `.next/types`). Fica commitado na forma do build; se aparecer como modificado depois de `pnpm dev`, não commitar. `tsc --noEmit` passa em checkout limpo (sem `.next`).
- **Atalhos "Montar escala" e menu**: os atalhos da home e de `/programas` abrem `/escalas?aba=montagem`. O item de menu "Montar escalas" (`packages/domain/src/navigation/menu.ts`) ainda aponta para `/escalas` puro (abre em Vagas se houver vaga urgente); mudar o `href` afeta o realce do item ativo e fica para a decisão dos menus por tema.

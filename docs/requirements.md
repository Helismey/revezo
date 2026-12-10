# Requisitos do Revezo

| Metadado | Valor |
|---|---|
| Status | Em revisão (alinhado ao código e aos ADRs em 2026-12-09; itens marcados "a definir" aguardam decisão) |
| Última atualização | 2026-12-09 |
| Responsável | Equipe Revezo |
| Fontes de verdade | `docs/adr/`, `packages/db/prisma/schema.prisma`, `packages/domain/src`, `apps/web/src/app/api` |

Convenções:
- IDs `RF-nn` (requisito funcional), `RNF-nn` (não funcional) e `RS-nn` (segurança) são estáveis: nunca reutilize nem renumere um ID; requisito removido recebe status "Descontinuado".
- A coluna **ADR** rastreia a decisão que sustenta o requisito. "—" significa que não há ADR dedicado (a regra vem apenas deste documento ou do código).
- A coluna **Status** dos requisitos usa só três valores: Implementado (existe no código), Parcial (existe com ressalva descrita) ou A definir. Todo "a definir" aponta para uma pergunta `Q-nn` da seção 6. O status das perguntas (seção 6) é outro: Aberta ou Resolvida.
- Terminologia: **escala** é o conjunto de atribuições (por exemplo, a escala de um programa); **atribuição** é a unidade individual (`Assignment`: uma pessoa em um slot). Os requisitos que tratam da unidade dizem "atribuição". Perfis: **ADMIN_MASTER** (Admin), **Pastor**, **Ancião**, **GESTOR** (Líder de Departamento, `DepartmentRole.MANAGER`) e **MEMBRO** (Voluntário). Ver glossário.
- Fuso horário: datas e limites por dia usam `America/Sao_Paulo` (`DEFAULT_TIMEZONE` em `packages/domain/src/scheduling/daily-limit.ts`). O cálculo das janelas dos lembretes compara instantes em milissegundos e não depende do fuso.

## 1. Perfis

A hierarquia de papéis é a do ADR-016 (`ROLE_HIERARCHY_LEVEL` em `packages/domain/src/authz/can.ts`). O papel global é o campo `User.globalRole`; o papel no departamento é `DepartmentMember.role`.

| Perfil (nome na documentação) | Papel no código | Nível | Escopo | Resumo das permissões |
|---|---|---|---|---|
| ADMIN_MASTER | `GlobalRole.ADMIN_MASTER` | 4 | Todas as igrejas | Tudo, incluindo ações técnicas (`system:technical:manage`: canais, flags, provedores), auditoria, importação e exportação de membros. Exige MFA (RS-02). |
| Pastor | `GlobalRole.PASTOR` | 3 | Igrejas vinculadas em `PastorChurch` (várias) | Operação completa nas suas igrejas, com seletor de congregação ativa. Não executa ações técnicas do sistema, não promove ninguém a ADMIN_MASTER e não rebaixa a si mesmo. |
| Ancião | `GlobalRole.ELDER` | 2 | 1 igreja (`User.churchId`) | Administração local: programas, departamentos, membros, aprovação de cadastros e de escalas. Não nomeia outro Ancião nem cargos superiores, não altera configurações da igreja e não altera recursos criados por níveis 3 e 4. |
| GESTOR (Líder de Departamento) | `DepartmentRole.MANAGER` em `DepartmentMember`, sobre `GlobalRole.USER` | 1 (papel global) | Só os departamentos em que é gestor | Gerencia membros, funções e escala do seu departamento; aprova cadastros e trocas dos seus departamentos; gera escalas apenas para os seus departamentos. |
| MEMBRO (Voluntário) | `GlobalRole.USER` com `DepartmentRole.MEMBER` | 1 | A própria conta e a própria escala | Vê a própria escala, define preferências e indisponibilidades, confirma, desmarca e pede troca. |

Notas:
- "GESTOR" e "Líder de Departamento" são o mesmo perfil. Ele não é um valor de `GlobalRole`: é a combinação de `USER` com `MANAGER` em um ou mais departamentos. Os nomes MEMBRO e Voluntário também se equivalem.
- Um usuário pode pertencer a vários departamentos, com papel diferente em cada um.
- Proteção hierárquica: quem tem nível inferior ao de quem criou um programa (`createdByRole`) não pode alterá-lo nem excluí-lo (`canModifyResourceByHierarchy`). Hoje só os programas gravam `createdByRole` (`api/programas/route.ts`); o departamento é criado sem esse campo e não há rota de edição que exerça a proteção. Ver Q-12.
- Ninguém altera o próprio papel global. Sempre deve existir ao menos um ADMIN_MASTER ativo (a exclusão de conta é bloqueada para o último).
- Contas com status diferente de `ACTIVE` (`PENDING`, `REJECTED`, `INACTIVE`) não executam nenhuma ação protegida.

Rastreio: ADR-016, ADR-017 (atribuição de cargos), ADR-006 (MFA do ADMIN_MASTER).

## 2. Requisitos funcionais

| ID | Requisito | Status | ADR |
|---|---|---|---|
| RF-01 | Autocadastro com aprovação (quem aprova: Q-02): a conta nasce `PENDING` e só acessa o sistema depois de aprovada por Admin, Pastor, Ancião ou gestor (este só para departamentos dele). Há tela de aprovações (`/aprovacoes`) com abas de cadastros e de escalas pendentes. | Implementado | ADR-018 |
| RF-02 | Cadastro completo do membro: nome, foto, nascimento, sexo, estado civil, telefones (principal e secundário, formato E.164), WhatsApp, e-mail, endereço, contato de emergência, data de batismo ou entrada, canal preferido, observações. Para menores de idade: indicador de menor, responsável e data do consentimento do responsável. | Parcial (a foto depende do armazenamento de RF-21) | ADR-020 |
| RF-03 | Departamentos com funções internas e equipes. Um membro pode ter várias funções em cada departamento. Desvincular um membro reprocessa as escalas futuras dele no departamento (substituição automática ou vaga aberta). | Implementado | ADR-017 |
| RF-04 | Programas com cronograma próprio (partes com horários, quantidade de pessoas por parte e função). Na criação, escolher os departamentos envolvidos. Clonar programa para outras datas. | Implementado | — |
| RF-05 | Programas recorrentes em lote: modelo de programa com regra de repetição semanal por dias ou por intervalo diário, limite de 100 ocorrências por operação, criação atômica e convocação dos gestores dos departamentos envolvidos. | Implementado | ADR-018 |
| RF-06 | Calendário mensal: visão em lista ou calendário em `/programas` (com filtro por departamento) e em `/minha-escala` (compromissos do mês do voluntário). | Implementado | ADR-018 |
| RF-07 | Escala manual e automática por slot (parte do programa + função), com pré-visualização antes de aplicar a geração automática. | Implementado | — |
| RF-08 | Aprovação de escalas geradas pela liderança: escalas geradas automaticamente por Pastor ou Ancião nascem `PENDING_APPROVAL`, não notificam o voluntário e só seguem após o Líder do Departamento aprovar (individualmente, em lote, ajustando o voluntário ou rejeitando). Escalas geradas pelo próprio Líder nascem `PENDING`. | Implementado | ADR-018 |
| RF-09 | Disponibilidade: dias preferidos da semana e períodos indisponíveis. | Implementado | — |
| RF-10 | Conflito: nunca sobrepor horários do mesmo usuário, entre departamentos (partes simultâneas de um programa com equipes diferentes são permitidas: Q-01). Horários contíguos (um termina quando o outro começa) não conflitam. Atribuições `DECLINED` e `SUBSTITUTED` não contam. | Implementado | ADR-004 |
| RF-11 | Limite diário: no máximo 2 atribuições por pessoa por dia (`MAX_DAILY_ASSIGNMENTS = 2`, dia no fuso `America/Sao_Paulo`). Se não houver candidato elegível, o slot fica aberto no painel de vagas abertas. | Implementado | ADR-004, ADR-012 |
| RF-12 | Lembretes automáticos D-7, D-2 e D-1 (janelas de 168 a 192 h, 48 a 72 h e 24 a 48 h antes do início do slot; cada janela inclui o início e exclui o fim), com no máximo um envio bem-sucedido por tipo e por atribuição (idempotência). Disparo por cron protegido por `CRON_SECRET`. Uma atribuição criada com menos de 24 h de antecedência não recebe lembrete. | Implementado | ADR-010, ADR-022 |
| RF-13 | Confirmação de presença sem login, por link de uso único (`/confirmar/[token]`), com opções de confirmar ou desmarcar. O token vale até o menor entre o início do slot e 7 dias após a emissão (`calculateTokenExpiration`, `maxDays = 7`). | Implementado | ADR-008 |
| RF-14 | Desmarcação com substituição automática, quando a flag `auto_substitution` está ativa: escolhe o substituto elegível (ativo, do departamento, com a função, disponível, sem conflito e abaixo do limite diário), ordenado por menos escalas nos últimos 60 dias e, no empate, maior tempo desde a última escala. Notifica o substituto e registra auditoria. Sem candidato, registra diagnóstico e a vaga fica aberta. Com a flag desligada, não há substituição automática. Por padrão a flag nasce desligada. | Parcial (ver nota 1) | ADR-012 |
| RF-15 | Trocas de escala (`SwapRequest`): pedido direcionado a um colega ou aberto à equipe; estados `PENDING_TARGET`, `PENDING_MANAGER`, `APPROVED`, `REJECTED`, `CANCELLED`. Nenhuma troca vale sem aprovação. A aprovação passa por `can(user, 'swap:approve', { churchId, departmentId })` em `approveSwapRequestWithLock`: aprovam o gestor do departamento, o ADMIN_MASTER, e Pastor ou Ancião apenas da igreja do departamento. Departamento sem igreja, Pastor sem igrejas e Ancião sem igreja são negados. A negação devolve 403 "Acesso negado" (igual para pedido inexistente) e é registrada em auditoria (`SWAP_REQUEST_REVIEW_DENIED`). A aprovação é transacional. | Implementado (PR #114; departamentos legados sem `churchId` ficam sem aprovação por Pastor/Ancião) | ADR-012 |
| RF-16 | Sobrecarga: alerta quando o voluntário serviu em 3 ou mais fins de semana consecutivos ou tem mais de 4 atribuições nos últimos 30 dias. Aparece nas telas de montagem e como orientação em `/minha-escala`. | Implementado | ADR-012 |
| RF-17 | Painel: próximas escalas, vagas abertas com sugestão de candidatos, sobrecarga e relatórios de participação e de histórico de escalas. Os gestores do departamento também recebem um alerta único por vaga aberta (slot com menos atribuições `PENDING` ou `CONFIRMED` que o necessário e início em até 168 h), enviado pelo cron diário, respeitando igreja, opt-out e flags. O painel usa outra definição de vaga aberta (inclui atribuições recusadas e conta as aguardando aprovação), ver glossário. | Implementado | ADR-012, ADR-022 |
| RF-18 | Notificações multicanal (WhatsApp, e-mail, Web Push e SMS) pelo canal preferido, com fallback (ordem: canal preferido, depois e-mail, push e WhatsApp), opt-out por canal e ativação por flag. O SMS é um stub que sempre falha (`sms-channel.ts`) e só é tentado quando é o canal preferido; ele não entra na cadeia de fallback. SMS está desligado por padrão (`sms_enabled`) e todos os membros nascem com opt-out de SMS. | Parcial (SMS não entrega; ver nota 2) | ADR-003, ADR-010, ADR-013 |
| RF-19 | Web Push (VAPID): inscrição e cancelamento por dispositivo, remoção automática de inscrições expiradas (HTTP 404 ou 410). Sem chaves VAPID, o canal opera em modo de simulação. | Implementado | ADR-013 |
| RF-20 | Agenda pessoal (ICS): download pontual do `.ics` e link de assinatura (`webcal` ou `https`) com token de validade de 365 dias, restrito às escalas do próprio membro. Cada pedido de link gera um token novo; não há revogação, e os tokens anteriores continuam válidos até expirar (ver Q-14). | Parcial | ADR-011 |
| RF-21 | Fotos e logo: o endpoint de upload apenas valida o arquivo e devolve uma URL simulada, sem armazenamento real. | Parcial (armazenamento de objetos a definir, Q-11) | — |
| RF-22 | Importação de membros por planilha CSV ou XLSX/XLS: o navegador envia o arquivo (multipart, até 5 MB) para `/api/membros/importar/preview`, que lê e valida no servidor e limita a prévia a 1.000 linhas; a confirmação envia JSON normalizado para `/api/membros/importar/confirmar` com validação Zod. O teto de 1.000 linhas (`MAX_IMPORT_ROWS`) vale na prévia, no schema de confirmação e em `batchImportMembersWithAudit`; a confirmação limita o corpo a 5 MB (413), tem limite de 10 por hora por usuário e devolve 400 para JSON inválido. Exportação de membros com proteção contra injeção de fórmula em CSV. Importação e exportação são restritas ao ADMIN_MASTER. | Implementado (PR #112) | ADR-020 |
| RF-23 | Recuperação de senha por link com token de uso único e validade de 30 minutos, resposta neutra que não revela se o e-mail existe e revogação de todas as sessões ao redefinir. | Implementado | ADR-007 |
| RF-24 | Multi-igreja: várias igrejas (`Church`) com isolamento por `churchId`; Pastor administra várias, Ancião e demais perfis ficam em uma. A congregação ativa do Pastor e do Admin é escolhida em seletor e guardada no cookie `active_church_id`. | Implementado | ADR-016 |
| RF-25 | Tema da igreja: nome, logo e cores configuráveis por igreja, com verificação de contraste. | Implementado | ADR-016 |
| RF-26 | Atribuição de cargos conforme a hierarquia: Admin atribui qualquer cargo; Pastor atribui de Pastor para baixo; Ancião só atribui papéis abaixo do seu; o Líder de Departamento gerencia a participação dos membros do seu departamento. | Implementado | ADR-017 |
| RF-27 | Aplicativo nativo via Capacitor (Android e iOS), com o mesmo código web, token de sessão em armazenamento seguro e push nativo. Já existem `apps/web/capacitor.config.ts`, as dependências `@capacitor/*` v8, os projetos nativos `apps/web/android/` e `apps/web/ios/` versionados, o componente `PushNotificationManager` e a rota `/api/auth/token`. Não consta publicação nas lojas. | Parcial (projetos nativos existem; publicação nas lojas a definir, Q-08) | ADR-015, ADR-021 |
| RF-28 | Direitos do titular (LGPD): exportar os próprios dados e solicitar exclusão. A exclusão anonimiza os dados pessoais e preserva o histórico das escalas (ver RNF-08). | Implementado | — |
| RF-29 | Auditoria: ações sensíveis e negadas são gravadas em `AuditLog` (somente inserção), com IP e resultado. Consulta restrita ao ADMIN_MASTER. | Implementado | ADR-005 |
| RF-30 | Feature flags (`FeatureFlag`) para canais e recursos como `whatsapp_enabled`, `sms_enabled` e `auto_substitution`, gerenciadas só pelo ADMIN_MASTER. Padrões: `whatsapp_enabled` vale ligado quando a flag não existe (`?? true` no despachante e na tela de canais); `sms_enabled` e `auto_substitution` valem desligados (`@default(false)` no schema). O seed não cria flags. | Implementado | ADR-010, ADR-012 |
| RF-31 | Limite diário de notificações: no máximo 10 por destinatário em 24 h (`maxDailyPerUser`), checado antes da reserva de envio e sem gravar `NotificationLog`. Após cada envio de WhatsApp há pausa de 1,5 s (anti-bloqueio). | Implementado | ADR-003, ADR-010 |

Notas:
1. RF-14: a substituição automática depende da flag `auto_substitution`, que por padrão é desligada (`flag?.enabled ?? false`; o schema tem `enabled @default(false)`; o seed não cria flags). A tela de canais só expõe `whatsapp_enabled` e `sms_enabled`; hoje a `auto_substitution` só liga por `POST /api/canais/flags`. Se a flag deve nascer ligada é **a definir** (Q-07).
2. RF-18: o WhatsApp usa adaptador não oficial por padrão de projeto (decisão aceita no ADR-003, com risco de bloqueio do número e necessidade de manter um servidor do adaptador). O código também suporta provedor oficial (`meta`). O SMS é um stub que sempre falha e só é tentado se for o canal preferido (a ordem de fallback é e-mail, push, WhatsApp). Provedor e custo do servidor estão **a definir** (Q-03).

## 3. Requisitos não funcionais

| ID | Requisito | Meta | Status | ADR |
|---|---|---|---|---|
| RNF-01 | Idioma: português do Brasil apenas, com acentuação correta. | 100% da interface | Implementado | — |
| RNF-02 | PWA responsivo: celular, tablet e desktop no navegador; instalável; suporte offline básico pelo service worker. | Celular primeiro | Implementado | ADR-001, ADR-015, ADR-021 |
| RNF-03 | Custo mensal: R$ 0 a baixo custo; provedores trocáveis por adaptador (`NotificationChannel`). Servidor do WhatsApp não oficial e contas de loja (Google Play e Apple Developer, ADR-015) são custos extras possíveis. | Teto em reais: a definir (Q-04) | Parcial | ADR-001, ADR-002, ADR-003 |
| RNF-04 | Desempenho: telas principais carregam abaixo de 2 s em celular médio. | 2 s (meta original, não medida) | A definir (falta método de medição e linha de base; Q-10) | — |
| RNF-05 | Capacidade: suportar 50+ membros por igreja, com crescimento. O limite superior não foi definido. | 50+ membros; teto a definir (Q-15) | A definir | — |
| RNF-06 | Disponibilidade: suficiente para uso semanal (pico no fim de semana). Banco gratuito pode hibernar; o ping `/api/cron/keepalive` mitiga. Meta de disponibilidade em % não definida. | % a definir (Q-09) | Parcial | ADR-014 |
| RNF-07 | Backup: dump diário criptografado pelo GitHub Actions, retenção de 30 dias, com scripts de teste de restauração. RPO e RTO não definidos. | Diário; RPO e RTO a definir (Q-09) | Implementado | ADR-014 |
| RNF-08 | LGPD: consentimento (versão e data dos termos aceitos), minimização, exportação e exclusão por anonimização. A trilha de auditoria é somente inserção e não é apagada na exclusão: ela guarda ids e metadados sem dados pessoais completos. Prazo de retenção dos logs: a definir (Q-05). | Prazos a definir | Parcial | ADR-014 |
| RNF-09 | Dados de menores de idade: marcação de menor, responsável e consentimento do responsável. Regras adicionais, como restrição de canais de contato, estão a definir. | A definir (Q-06) | Parcial | — |
| RNF-10 | Isolamento por igreja: toda consulta e rota que acessa dados de igreja deve filtrar por `churchId` (ou pela igreja ativa) e validar `can(user, ação, { churchId })`. Ancião e demais perfis nunca acessam outra igreja (anti-IDOR). O isolamento é lógico, feito na aplicação: não há Row Level Security no banco. `can()` nega por padrão (PR #111): Pastor sem vínculos em `PastorChurch` e Ancião ou USER sem `churchId` não acessam recurso de igreja, e `getCurrentUserContext` devolve nulo (401) se o usuário não existe ou o banco falha. O mesmo vale em `packages/domain/src/authz/scope.ts` (`isInChurchScope` e `build*ScopeWhere`): Pastor sem vínculos recebe filtro negado, igreja pedida fora do vínculo é negada, e Ancião ou USER sem `churchId` não herdam a igreja informada pelo cliente. | Nenhum acesso entre igrejas | Implementado (`can()` e `scope.ts` fecham por padrão) | ADR-016 |
| RNF-11 | Concorrência: atribuições e trocas gravam em transação com bloqueio por usuário, repetindo as checagens de conflito e limite diário dentro da transação. O bloqueio é por `pg_advisory_xact_lock`, compatível com pooler em modo transação. | Sem violação de RF-10 e RF-11 sob concorrência | Implementado | ADR-004, ADR-014 |
| RNF-12 | Idempotência de lembretes: no máximo um envio bem-sucedido por atribuição e tipo, garantido no banco por `NotificationLog.dedupeKey` única, com reserva antes do envio. Seguro para execuções concorrentes e para os dois agendadores (Vercel Cron e GitHub Actions). | 1 por atribuição e tipo | Implementado | ADR-010, ADR-022 |
| RNF-13 | Evolução: as regras de negócio ficam em `packages/domain` (funções puras, sem dependência de framework), reaproveitáveis pelo app móvel. | — | Implementado | ADR-015, ADR-019 |

## 4. Requisitos de segurança

Detalhes em `.agent/rules/10` a `20`, `docs/security/` e `docs/security/threat-model.md`.

| ID | Requisito | Status | ADR |
|---|---|---|---|
| RS-01 | Senhas com scrypt nativo do Node.js (N=16384, r=8, p=1, salt de 16 bytes, comparação em tempo constante). Argon2id não é usado; migração futura é possível pelo formato versionado do hash. | Implementado | ADR-009 |
| RS-02 | MFA TOTP obrigatório para ADMIN_MASTER e opcional para os demais, com 8 códigos de recuperação guardados como hash. | Implementado | ADR-006 |
| RS-03 | Autorização por escopo no servidor (`can()`), negando por padrão; sessão segura por cookie e, no app móvel, token Bearer. | Implementado | ADR-005, ADR-015, ADR-016 |
| RS-04 | Validação de toda entrada com Zod (`packages/contracts`) e cabeçalhos de segurança. | Implementado | ADR-005 |
| RS-05 | Tokens de ação (recuperação de senha, confirmação de presença, feed de calendário): 32 bytes aleatórios e só o hash SHA-256 no banco. Validade: recuperação de senha, 30 minutos; confirmação de presença, o menor entre o início do slot e 7 dias; feed de calendário, 365 dias. Recuperação e confirmação são de uso único (`usedAt`); o feed de calendário não é (`usedAt` nunca é marcado; ver RF-20 e Q-14). | Parcial (feed de calendário sem uso único nem revogação) | ADR-007, ADR-008, ADR-011 |
| RS-06 | Criptografia de campos sensíveis com AES-256-GCM (segredo MFA, observações e dados de responsáveis). Em produção, `FIELD_ENCRYPTION_KEY` é obrigatória: ausente ou inválida, as operações falham fechado (sem texto claro), via `getFieldEncryptionKey` em `packages/domain/src/crypto/field-key.ts`. A leitura tenta `FIELD_ENCRYPTION_KEY` primeiro e `AUTH_SECRET` só para dados legados. O segredo MFA continua cifrado com `SESSION_SECRET`. Pré-requisito de implantação: definir a chave (`openssl rand -hex 32`) antes do deploy e não rotacioná-la sem re-cifrar (ver `docs/security/field-encryption-key.md`). A ferramenta `reencrypt:fields` re-cifra registros antigos em texto claro ou cifrados com chave legada (runbook no mesmo documento). | Implementado (PR #113 e ferramenta de re-cifragem; execução em produção pendente) | ADR-005, ADR-020 |
| RS-07 | Auditoria somente inserção (`AuditLog`). | Implementado | ADR-005 |
| RS-08 | Opt-out de notificações por canal, respeitado pelo despachante. | Implementado | ADR-010 |
| RS-09 | Backups criptografados e com restauração testada. | Implementado | ADR-014 |
| RS-10 | CI com auditoria de dependências e varredura de segredos; agente de IA com permissões restritas. Detalhes e evidências em `docs/security/`. | Parcial (conferir evidências em `docs/security/`) | ADR-005 |
| RS-11 | Limite de tentativas por IP e por usuário (`HybridRateLimiter`): login (5 em 15 min), recuperação de senha (3 em 15 min), autocadastro (5 por hora) e upload (10 por hora, com bloqueio de 1 hora; na prática a décima tentativa já é bloqueada e tentativas rejeitadas consomem cota). Sem Redis (ou se ele falhar em execução), o limitador cai para memória local. | Implementado | ADR-005 |
| RS-12 | Webhook do WhatsApp (`/api/webhooks/whatsapp`): exige `WEBHOOK_SECRET` em produção, valida assinatura HMAC e timestamp com tolerância de 5 minutos, e a resposta "PARAR" marca `optOutWhatsapp` do membro. | Implementado | ADR-010 |

## 5. Fora do escopo (por enquanto)

Check-in infantil, pequenos grupos, biblioteca de músicas e SMS ativo por padrão.

SMS: o canal existe no código e aparece no diagrama de arquitetura, mas fica desligado atrás da flag `sms_enabled` (padrão desligado) e com opt-out de SMS por padrão. "Fora do escopo" significa que ele não é entregue como funcionalidade ativa nem sustentada em custo; ele só será ligado por decisão explícita.

## 6. Perguntas em aberto

| ID | Pergunta | Assunção atual | Responsável | Status |
|---|---|---|---|---|
| Q-01 | Um mesmo programa pode ter partes em horários simultâneos com equipes diferentes? | Sim. O modelo (`ProgramSlot` por departamento) permite. O conflito é checado por usuário, não por programa. | Responsável pelo projeto | Aberta (assunção a confirmar) |
| Q-02 | Quem pode aprovar cadastros: só o admin ou também o gestor? | Admin, Pastor e Ancião aprovam; o gestor aprova só nos seus departamentos (`registration:approve` em `can.ts`). | Responsável pelo projeto | Aberta (implementado; confirmar com a liderança) |
| Q-03 | Qual número de WhatsApp dedicado e qual provedor usar (adaptador não oficial ou API oficial `meta`)? Quem hospeda o servidor do adaptador? | Número dedicado a providenciar; e-mail e push como fallback gratuito. | Liderança da igreja | Aberta |
| Q-04 | Qual o teto de custo mensal aceitável em reais? | "R$ 0 a baixo custo"; valor numérico não definido. | Responsável pelo projeto | Aberta |
| Q-05 | Por quanto tempo reter `AuditLog` e `NotificationLog` e como conciliar com o pedido de exclusão (LGPD)? | Logs preservados sem dados pessoais completos; prazo não definido. | Responsável pelo projeto e encarregado de dados | Aberta |
| Q-06 | Quando um menor de idade pode ser escalado e quais canais podem contatá-lo ou o responsável? | Campos do responsável e do consentimento existem; regras de uso não estão definidas. | Liderança da igreja | Aberta |
| Q-07 | A flag `auto_substitution` deve vir ligada por padrão? | Hoje nasce desligada (`@default(false)`, seed sem flags) e só liga por `POST /api/canais/flags`. | Responsável pelo projeto | Aberta |
| Q-08 | A igreja vai publicar o app nas lojas (Google Play e Apple Developer)? | Não por ora; PWA é a entrega principal. | Liderança da igreja | Aberta |
| Q-09 | Qual a meta de disponibilidade, RPO e RTO? (RNF-06, RNF-07) | Backup diário; metas não definidas. | Responsável pelo projeto | Aberta |
| Q-10 | Como medir o desempenho (RNF-04) e qual a linha de base? | Meta original de 2 s, sem medição. | Responsável pelo projeto | Aberta |
| Q-11 | Onde guardar fotos e logo (RF-21)? Qual serviço de armazenamento de objetos e com qual custo? | O endpoint de upload só valida e devolve URL simulada. | Responsável pelo projeto | Aberta |
| Q-12 | Departamentos devem gravar `createdByRole` e ter a proteção hierárquica, como os programas? | Hoje só programas gravam `createdByRole`; departamentos são criados sem ele e não há rota de edição que exerça a proteção. | Responsável pelo projeto | Aberta |
| Q-13 | Como fechar as brechas de `can()` (RNF-10): Pastor sem vínculos, Ancião e USER sem `churchId`, fallback sem `churchId` em erro de banco? | Hoje as brechas existem; a negação por padrão não cobre esses casos. | Responsável pelo projeto | Resolvida (PR #111: `can()` e contexto; `scope.ts` no PR seguinte). |
| Q-14 | O link de assinatura do calendário deve ter revogação, uso de um token ativo por vez e validade menor que 365 dias? | Hoje cada pedido cria token novo; os anteriores continuam válidos até expirar. | Responsável pelo projeto | Aberta |
| Q-15 | Qual o teto de membros por igreja que o sistema deve suportar (RNF-05)? | 50+ membros; teto não definido. | Responsável pelo projeto | Aberta |
| Q-16 | O teto de 1.000 linhas da importação deve valer também na confirmação, no servidor? | Hoje só a prévia limita; `/api/membros/importar/confirmar` aceita mais. | Responsável pelo projeto | Resolvida (PR #112). |
| Q-17 | Pastor e Ancião devem poder aprovar trocas, e a rota `trocas/aprovar` deve passar por `can()`? | A regra de negócio autoriza Pastor e Ancião (sem igreja no departamento, qualquer um); a rota não usa `can()`. | Responsável pelo projeto | Resolvida (PR #114, ação `swap:approve`). |
| Q-18 | A `FIELD_ENCRYPTION_KEY` deve ser obrigatória em produção, sem fallback para `SESSION_SECRET` ou `AUTH_SECRET` e sem gravação em texto claro? | Hoje é opcional, com comportamentos diferentes por ponto de uso (RS-06). | Responsável pelo projeto | Resolvida (PR #113; dados legados via `reencrypt:fields`, execução em produção pendente). |
| Q-19 | Quem monitora as falhas de envio do cron de lembretes, o status HTTP deve refletir `failureCount` e como detectar e liberar reservas órfãs (`dedupeKey` com `success=false`)? | Hoje a rota devolve 200 mesmo com falhas de envio e não há rotina de limpeza das reservas. | Responsável pelo projeto | Aberta |

## 7. Glossário

| Termo | Significado |
|---|---|
| Escala | Conjunto de atribuições de pessoas a slots de programas. |
| Atribuição | Unidade da escala: uma pessoa em um slot (`Assignment`). Estados: `PENDING`, `PENDING_APPROVAL`, `CONFIRMED`, `DECLINED`, `SUBSTITUTED`. |
| `PENDING_APPROVAL` | Atribuição gerada por Pastor ou Ancião que aguarda a aprovação do Líder do Departamento; não notifica o voluntário (RF-08). |
| Slot | Parte de um programa que exige uma função e uma quantidade de pessoas, com horário de início e fim (`ProgramSlot`). |
| Programa | Evento ou culto com data, partes (slots) e departamentos envolvidos. |
| Departamento | Ministério ou equipe da igreja (por exemplo, louvor, recepção), com funções internas. |
| Função | Papel interno de um departamento que o membro pode exercer (`DepartmentFunction`). |
| GESTOR | Líder de Departamento: membro com `DepartmentRole.MANAGER` em um departamento. Na documentação, "gestor" e "Líder" são sinônimos; `MANAGER` é o valor no código. |
| MEMBRO | Voluntário: usuário comum (`GlobalRole.USER`) com `DepartmentRole.MEMBER`. |
| ADMIN_MASTER | Papel global de nível 4 (`GlobalRole.ADMIN_MASTER`); "Admin" é a forma curta nos textos. |
| Equipe | Subgrupo de um departamento (RF-03). |
| Congregação | Cada igreja cadastrada (`Church`); o Pastor administra várias (RF-24). |
| Programa recorrente | Modelo de programa com regra de repetição que gera várias ocorrências em lote (RF-05). |
| Reserva | Linha de `NotificationLog` com `dedupeKey` gravada antes do envio para garantir idempotência; se nenhum canal entrega, é apagada (RNF-12). |
| `NotificationLog` | Registro de cada tentativa de notificação por canal, com sucesso ou falha e `dedupeKey` única. |
| `dedupeKey` | Chave única de idempotência de uma notificação (RNF-12, ADR-022). |
| `AuditLog` | Trilha de auditoria somente inserção (RF-29). |
| Substituição automática | Escolha do substituto elegível quando alguém desmarca ou é desvinculado (RF-14). |
| Troca (`SwapRequest`) | Pedido entre voluntários para trocar de escala, sempre aprovado pelo gestor (RF-15). |
| Vaga aberta | Slot com menos pessoas do que o necessário. Há duas definições no código: no painel, atribuições ativas em número menor que o necessário ou ao menos uma atribuição recusada; no alerta do cron, só atribuições `PENDING` ou `CONFIRMED` contam (as `PENDING_APPROVAL` não), o que pode alertar um slot cheio de atribuições aguardando aprovação. A divergência é um risco conhecido. |
| Sobrecarga | 3 ou mais fins de semana consecutivos servidos, ou mais de 4 escalas em 30 dias (RF-16). |
| D-7, D-2, D-1 | Lembretes enviados quando o início do slot está a 168 a 192 h (D-7), 48 a 72 h (D-2) ou 24 a 48 h (D-1); cada janela é `[início, fim)`: inclui o limite inferior e exclui o superior (RF-12). |
| `churchId` | Identificador da igreja usado como chave de isolamento dos dados (RNF-10). |
| Igreja ativa | Congregação selecionada por Pastor ou Admin, guardada em `active_church_id` (RF-24). |
| Token de ação (`ActionToken`) | Token aleatório guardado apenas como hash, com validade por finalidade; recuperação de senha e confirmação de presença são de uso único, o feed de calendário não (RS-05). |
| Feature flag | Chave liga/desliga de recurso, gerenciada pelo ADMIN_MASTER (RF-30). |
| Adaptador de canal | Implementação de `NotificationChannel` para um provedor (RF-18). |
| LGPD | Lei Geral de Proteção de Dados (Lei 13.709/2018). |
| PWA | Aplicativo web instalável, com service worker e notificações push. |
| RLS (Row Level Security) | Isolamento de linhas feito pelo banco. O Revezo não usa; o isolamento é na aplicação (RNF-10). |
| VAPID | Par de chaves que identifica o servidor no Web Push (RF-19). |
| RPO | Perda máxima de dados aceitável, medida em tempo; não definido (Q-09). |
| RTO | Tempo máximo aceitável para restaurar o serviço; não definido (Q-09). |

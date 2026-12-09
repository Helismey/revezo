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
- A coluna **Status** usa: Implementado (existe no código), Parcial (existe com ressalva descrita) ou A definir.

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
- Proteção hierárquica: quem tem nível inferior ao de quem criou um programa ou departamento (`createdByRole`) não pode alterá-lo nem excluí-lo (`canModifyResourceByHierarchy`).
- Ninguém altera o próprio papel global. Sempre deve existir ao menos um ADMIN_MASTER ativo (a exclusão de conta é bloqueada para o último).
- Contas com status diferente de `ACTIVE` (`PENDING`, `REJECTED`, `INACTIVE`) não executam nenhuma ação protegida.

Rastreio: ADR-016, ADR-017 (atribuição de cargos), ADR-006 (MFA do ADMIN_MASTER).

## 2. Requisitos funcionais

| ID | Requisito | Status | ADR |
|---|---|---|---|
| RF-01 | Autocadastro com aprovação: a conta nasce `PENDING` e só acessa o sistema depois de aprovada por Admin, Pastor, Ancião ou gestor (este só para departamentos dele). Há tela de aprovações (`/aprovacoes`) com abas de cadastros e de escalas pendentes. | Implementado | ADR-018 |
| RF-02 | Cadastro completo do membro: nome, foto, nascimento, sexo, estado civil, telefones (principal e secundário, formato E.164), WhatsApp, e-mail, endereço, contato de emergência, data de batismo ou entrada, canal preferido, observações. Para menores de idade: indicador de menor, responsável e data do consentimento do responsável. | Implementado (ver RF-21 sobre upload de foto) | ADR-020 |
| RF-03 | Departamentos com funções internas e equipes. Um membro pode ter várias funções em cada departamento. Desvincular um membro reprocessa as escalas futuras dele no departamento (substituição automática ou vaga aberta). | Implementado | ADR-017 |
| RF-04 | Programas com cronograma próprio (partes com horários, quantidade de pessoas por parte e função). Na criação, escolher os departamentos envolvidos. Clonar programa para outras datas. | Implementado | — |
| RF-05 | Programas recorrentes em lote: modelo de programa com regra de repetição semanal por dias ou por intervalo diário, limite de 100 ocorrências por operação, criação atômica e convocação dos gestores dos departamentos envolvidos. | Implementado | ADR-018 |
| RF-06 | Calendário mensal: visão em lista ou calendário em `/programas` (com filtro por departamento) e em `/minha-escala` (compromissos do mês do voluntário). | Implementado | ADR-018 |
| RF-07 | Escala manual e automática por slot (parte do programa + função), com pré-visualização antes de aplicar a geração automática. | Implementado | — |
| RF-08 | Aprovação de escalas geradas pela liderança: escalas geradas automaticamente por Pastor ou Ancião nascem `PENDING_APPROVAL`, não notificam o voluntário e só seguem após o Líder do Departamento aprovar (individualmente, em lote, ajustando o voluntário ou rejeitando). Escalas geradas pelo próprio Líder nascem `PENDING`. | Implementado | ADR-018 |
| RF-09 | Disponibilidade: dias preferidos da semana e períodos indisponíveis. | Implementado | — |
| RF-10 | Conflito: nunca sobrepor horários do mesmo usuário, entre departamentos. Horários contíguos (um termina quando o outro começa) não conflitam. Escalas `DECLINED` e `SUBSTITUTED` não contam. | Implementado | ADR-004 |
| RF-11 | Limite diário: no máximo 2 escalas por pessoa por dia (`MAX_DAILY_ASSIGNMENTS = 2`). Se não houver candidato elegível, o slot fica aberto no painel de vagas abertas. | Implementado | ADR-004, ADR-012 |
| RF-12 | Lembretes automáticos D-7, D-2 e D-1 (janelas de 168 a 192 h, 48 a 72 h e 24 a 48 h antes da escala), com no máximo um envio bem-sucedido por tipo e por escala (idempotência). Disparo por cron protegido por `CRON_SECRET`. | Implementado | ADR-010 |
| RF-13 | Confirmação de presença sem login, por link de uso único (`/confirmar/[token]`), com opções de confirmar ou desmarcar. | Implementado | ADR-008 |
| RF-14 | Desmarcação com substituição automática, quando a flag `auto_substitution` está ativa: escolhe o substituto elegível (ativo, do departamento, com a função, disponível, sem conflito e abaixo do limite diário), ordenado por menos escalas nos últimos 60 dias e, no empate, maior tempo desde a última escala. Notifica o substituto e registra auditoria. Sem candidato, registra diagnóstico e a vaga fica aberta. Com a flag desligada, não há substituição automática. | Parcial (ver nota 1) | ADR-012 |
| RF-15 | Trocas de escala (`SwapRequest`): pedido direcionado a um colega ou aberto à equipe; estados `PENDING_TARGET`, `PENDING_MANAGER`, `APPROVED`, `REJECTED`, `CANCELLED`. Nenhuma troca vale sem aprovação do gestor do departamento (ou ADMIN_MASTER). A aprovação é transacional. | Implementado | ADR-012 |
| RF-16 | Sobrecarga: alerta quando o voluntário serviu em 3 ou mais fins de semana consecutivos ou tem mais de 4 escalas nos últimos 30 dias. Aparece nas telas de montagem e como orientação em `/minha-escala`. | Implementado | ADR-012 |
| RF-17 | Painel: próximas escalas, vagas abertas com sugestão de candidatos, sobrecarga e relatórios de participação e de histórico de escalas. Os gestores do departamento também recebem um alerta único por vaga aberta (slot com menos escalas ativas que o necessário e início em até 168 h), enviado pelo cron diário, respeitando igreja, opt-out e flags. | Implementado | ADR-012 |
| RF-18 | Notificações multicanal (WhatsApp, e-mail, Web Push e SMS) pelo canal preferido, com fallback, opt-out por canal e ativação por flag. SMS está desligado por padrão (`sms_enabled`) e todos os membros nascem com opt-out de SMS. | Implementado (ver nota 2) | ADR-003, ADR-010, ADR-013 |
| RF-19 | Web Push (VAPID): inscrição e cancelamento por dispositivo, remoção automática de inscrições expiradas (HTTP 404 ou 410). Sem chaves VAPID, o canal opera em modo de simulação. | Implementado | ADR-013 |
| RF-20 | Agenda pessoal (ICS): download pontual do `.ics` e link de assinatura (`webcal` ou `https`) com token revogável e regenerável, restrito às escalas do próprio membro. | Implementado | ADR-011 |
| RF-21 | Fotos e logo: o endpoint de upload apenas valida o arquivo e devolve uma URL simulada, sem armazenamento real. | Parcial (armazenamento de objetos a definir) | — |
| RF-22 | Importação de membros por planilha CSV ou XLSX/XLS: leitura e prévia no navegador, envio de JSON normalizado, no máximo 1.000 linhas por lote, validação Zod no servidor. Exportação de membros com proteção contra injeção de fórmula em CSV. Importação e exportação são restritas ao ADMIN_MASTER. | Implementado | ADR-020 |
| RF-23 | Recuperação de senha por link com token de uso único e validade de 30 minutos, resposta neutra que não revela se o e-mail existe e revogação de todas as sessões ao redefinir. | Implementado | ADR-007 |
| RF-24 | Multi-igreja: várias igrejas (`Church`) com isolamento por `churchId`; Pastor administra várias, Ancião e demais perfis ficam em uma. A congregação ativa do Pastor e do Admin é escolhida em seletor e guardada no cookie `active_church_id`. | Implementado | ADR-016 |
| RF-25 | Tema da igreja: nome, logo e cores configuráveis por igreja, com verificação de contraste. | Implementado | ADR-016 |
| RF-26 | Atribuição de cargos conforme a hierarquia: Admin atribui qualquer cargo; Pastor atribui de Pastor para baixo; Ancião só atribui papéis abaixo do seu; o Líder de Departamento gerencia a participação dos membros do seu departamento. | Implementado | ADR-017 |
| RF-27 | Aplicativo nativo via Capacitor (Android e iOS), com o mesmo código web, token de sessão em armazenamento seguro e push nativo. | Parcial (empacotamento previsto; publicação nas lojas depende de decisão da igreja) | ADR-015 |
| RF-28 | Direitos do titular (LGPD): exportar os próprios dados e solicitar exclusão. A exclusão anonimiza os dados pessoais e preserva o histórico das escalas (ver RNF-08). | Implementado | — |
| RF-29 | Auditoria: ações sensíveis e negadas são gravadas em `AuditLog` (somente inserção), com IP e resultado. Consulta restrita ao ADMIN_MASTER. | Implementado | ADR-005 |
| RF-30 | Feature flags (`FeatureFlag`) para canais e recursos como `whatsapp_enabled`, `sms_enabled` e `auto_substitution`, gerenciadas só pelo ADMIN_MASTER. | Implementado | ADR-010, ADR-012 |

Notas:
1. RF-14: a documentação anterior descrevia a substituição como sempre ativa. O comportamento real depende da flag `auto_substitution`. O valor padrão da flag em produção é **a definir** (ver pergunta Q-07).
2. RF-18: o WhatsApp usa adaptador não oficial (ADR-003, status "Proposta" no próprio ADR). Há risco de bloqueio do número e é preciso manter um servidor do adaptador. Os provedores suportados e o custo desse servidor estão **a definir** (Q-03).

## 3. Requisitos não funcionais

| ID | Requisito | Meta | Status | ADR |
|---|---|---|---|---|
| RNF-01 | Idioma: português do Brasil apenas, com acentuação correta. | 100% da interface | Implementado | — |
| RNF-02 | PWA responsivo: celular, tablet e desktop no navegador; instalável; suporte offline básico pelo service worker. | Celular primeiro | Implementado | ADR-001, ADR-015 |
| RNF-03 | Custo mensal: R$ 0 a baixo custo; provedores trocáveis por adaptador (`NotificationChannel`). Servidor do WhatsApp não oficial e contas de loja (Google Play e Apple Developer, ADR-015) são custos extras possíveis. | Teto em reais: a definir (Q-04) | Parcial | ADR-001, ADR-002, ADR-003 |
| RNF-04 | Desempenho: telas principais carregam abaixo de 2 s em celular médio. | 2 s (meta original, não medida) | A definir (falta método de medição e linha de base) | — |
| RNF-05 | Capacidade: suportar 50+ membros por igreja, com crescimento. O limite superior não foi definido. | 50+ membros; teto a definir | A definir | — |
| RNF-06 | Disponibilidade: suficiente para uso semanal (pico no fim de semana). Banco gratuito pode hibernar; o ping `/api/cron/keepalive` mitiga. Meta de disponibilidade em % não definida. | % a definir | Parcial | ADR-014 |
| RNF-07 | Backup: dump diário criptografado pelo GitHub Actions, retenção de 30 dias, com scripts de teste de restauração. RPO e RTO não definidos. | Diário; RPO e RTO a definir | Implementado | ADR-014 |
| RNF-08 | LGPD: consentimento (versão e data dos termos aceitos), minimização, exportação e exclusão por anonimização. A trilha de auditoria é somente inserção e não é apagada na exclusão: ela guarda ids e metadados sem dados pessoais completos. Prazo de retenção dos logs: a definir (Q-05). | Prazos a definir | Parcial | ADR-014 |
| RNF-09 | Dados de menores de idade: marcação de menor, responsável e consentimento do responsável. Regras adicionais, como restrição de canais de contato, estão a definir. | A definir | Parcial | — |
| RNF-10 | Isolamento por igreja: toda consulta e rota que acessa dados de igreja deve filtrar por `churchId` (ou pela igreja ativa) e validar `can(user, ação, { churchId })`. Ancião e demais perfis nunca acessam outra igreja (anti-IDOR). O isolamento é lógico, feito na aplicação: não há Row Level Security no banco. | Nenhum acesso entre igrejas | Implementado (revisão periódica necessária) | ADR-016 |
| RNF-11 | Concorrência: atribuições e trocas gravam em transação com bloqueio por usuário, repetindo as checagens de conflito e limite diário dentro da transação. O bloqueio é por `pg_advisory_xact_lock`, compatível com pooler em modo transação. | Sem violação de RF-10 e RF-11 sob concorrência | Implementado | ADR-004, ADR-014 |
| RNF-12 | Idempotência de lembretes: no máximo um envio bem-sucedido por escala e tipo, garantido no banco por `NotificationLog.dedupeKey` única, com reserva antes do envio. Seguro para execuções concorrentes e para os dois agendadores (Vercel Cron e GitHub Actions). | 1 por escala e tipo | Atendido | ADR-010, ADR-022 |
| RNF-13 | Evolução: as regras de negócio ficam em `packages/domain` (funções puras, sem dependência de framework), reaproveitáveis pelo app móvel. | — | Implementado | ADR-015, ADR-019 |

## 4. Requisitos de segurança

Detalhes em `.agent/rules/10` a `20`, `docs/security/` e `docs/security/threat-model.md`.

| ID | Requisito | Status | ADR |
|---|---|---|---|
| RS-01 | Senhas com scrypt nativo do Node.js (N=16384, r=8, p=1, salt de 16 bytes, comparação em tempo constante). Argon2id não é usado; migração futura é possível pelo formato versionado do hash. | Implementado | ADR-009 |
| RS-02 | MFA TOTP obrigatório para ADMIN_MASTER e opcional para os demais, com 8 códigos de recuperação guardados como hash. | Implementado | ADR-006 |
| RS-03 | Autorização por escopo no servidor (`can()`), negando por padrão; sessão segura por cookie e, no app móvel, token Bearer. | Implementado | ADR-005, ADR-015, ADR-016 |
| RS-04 | Validação de toda entrada com Zod (`packages/contracts`) e cabeçalhos de segurança. | Implementado | ADR-005 |
| RS-05 | Tokens de ação (recuperação de senha, confirmação de presença, feed de calendário): 32 bytes aleatórios, só o hash SHA-256 no banco, uso único e validade limitada. | Implementado | ADR-007, ADR-008, ADR-011 |
| RS-06 | Criptografia de campos sensíveis com AES-256-GCM (segredo MFA, observações e dados de responsáveis). A variável `FIELD_ENCRYPTION_KEY` é opcional no ambiente; o comportamento sem a chave deve ser verificado antes do uso em produção. | Parcial | ADR-020 |
| RS-07 | Auditoria somente inserção (`AuditLog`). | Implementado | ADR-005 |
| RS-08 | Opt-out de notificações por canal, respeitado pelo despachante. | Implementado | ADR-010 |
| RS-09 | Backups criptografados e com restauração testada. | Implementado | ADR-014 |
| RS-10 | CI com auditoria de dependências e varredura de segredos; agente de IA com permissões restritas. | Ver `docs/security/` | — |

## 5. Fora do escopo (por enquanto)

Check-in infantil, pequenos grupos, biblioteca de músicas e SMS ativo por padrão.

SMS: o canal existe no código e aparece no diagrama de arquitetura, mas fica desligado atrás da flag `sms_enabled` (padrão desligado) e com opt-out de SMS por padrão. "Fora do escopo" significa que ele não é entregue como funcionalidade ativa nem sustentada em custo; ele só será ligado por decisão explícita.

## 6. Perguntas em aberto

| ID | Pergunta | Assunção atual | Responsável | Status |
|---|---|---|---|---|
| Q-01 | Um mesmo programa pode ter partes em horários simultâneos com equipes diferentes? | Sim. O modelo (`ProgramSlot` por departamento) permite. O conflito é checado por usuário, não por programa. | Responsável pelo projeto | Assumida (confirmar) |
| Q-02 | Quem pode aprovar cadastros: só o admin ou também o gestor? | Admin, Pastor e Ancião aprovam; o gestor aprova só nos seus departamentos (`registration:approve` em `can.ts`). | Responsável pelo projeto | Implementada; confirmar com a liderança |
| Q-03 | Qual número de WhatsApp dedicado e qual provedor usar (não oficial ou API oficial)? Quem hospeda o servidor do adaptador? | Número dedicado a providenciar; e-mail e push como fallback gratuito. | Liderança da igreja | Aberta |
| Q-04 | Qual o teto de custo mensal aceitável em reais? | "R$ 0 a baixo custo"; valor numérico não definido. | Responsável pelo projeto | Aberta |
| Q-05 | Por quanto tempo reter `AuditLog` e `NotificationLog` e como conciliar com o pedido de exclusão (LGPD)? | Logs preservados sem dados pessoais completos; prazo não definido. | Responsável pelo projeto e encarregado de dados | Aberta |
| Q-06 | Quando um menor de idade pode ser escalado e quais canais podem contatá-lo ou o responsável? | Campos do responsável e do consentimento existem; regras de uso não estão definidas. | Liderança da igreja | Aberta |
| Q-07 | A flag `auto_substitution` deve vir ligada por padrão? | Depende da flag; padrão em produção não confirmado. | Responsável pelo projeto | Aberta |
| Q-08 | A igreja vai publicar o app nas lojas (Google Play e Apple Developer)? | Não por ora; PWA é a entrega principal. | Liderança da igreja | Aberta |
| Q-09 | Qual a meta de disponibilidade, RPO e RTO? | Backup diário; metas não definidas. | Responsável pelo projeto | Aberta |

## 7. Glossário

| Termo | Significado |
|---|---|
| Escala | Conjunto de atribuições de pessoas a slots de programas. No código, cada atribuição individual é um `Assignment`. |
| Slot | Parte de um programa que exige uma função e uma quantidade de pessoas, com horário de início e fim (`ProgramSlot`). |
| Programa | Evento ou culto com data, partes (slots) e departamentos envolvidos. |
| Departamento | Ministério ou equipe da igreja (por exemplo, louvor, recepção), com funções internas. |
| Função | Papel interno de um departamento que o membro pode exercer (`DepartmentFunction`). |
| GESTOR | Líder de Departamento: membro com `DepartmentRole.MANAGER` em um departamento. |
| MEMBRO | Voluntário: usuário comum (`GlobalRole.USER`) com `DepartmentRole.MEMBER`. |
| Substituição automática | Escolha do substituto elegível quando alguém desmarca ou é desvinculado (RF-14). |
| Troca (`SwapRequest`) | Pedido entre voluntários para trocar de escala, sempre aprovado pelo gestor (RF-15). |
| Vaga aberta | Slot com menos pessoas do que o necessário e sem candidato elegível. |
| Sobrecarga | 3 ou mais fins de semana consecutivos servidos, ou mais de 4 escalas em 30 dias (RF-16). |
| D-7, D-2, D-1 | Lembretes enviados 7, 2 e 1 dia antes da escala (RF-12). |
| `churchId` | Identificador da igreja usado como chave de isolamento dos dados (RNF-10). |
| Igreja ativa | Congregação selecionada por Pastor ou Admin, guardada em `active_church_id` (RF-24). |
| Token de ação (`ActionToken`) | Token de uso único e curta duração, guardado apenas como hash (RS-05). |
| Feature flag | Chave liga/desliga de recurso, gerenciada pelo ADMIN_MASTER (RF-30). |
| Adaptador de canal | Implementação de `NotificationChannel` para um provedor (RF-18). |
| LGPD | Lei Geral de Proteção de Dados (Lei 13.709/2018). |
| PWA | Aplicativo web instalável, com service worker e notificações push. |

# Análise de fluxos e unificação de telas

> Status (revisado em 13/12/2026): **a análise (Fases 1 e 2) deu origem à implementação.** U1, U2, U3a e U3b estão implementadas, os redirects das rotas antigas existem, as decisões da seção 6 estão registradas na seção 10 e o menu tem 13 itens. Os menus por tema (Fase 3, `docs/proposta-menus.md`) seguem pendentes de aprovação. O texto original da análise foi mantido como registro do estado **antes**: onde ele diz "hoje", leia "antes das unificações". As seções 2.1, 7 e 8 ganharam a nota ou a coluna de situação atual.
> Branch: `analise/unificacao-telas`. Método: 6 agentes (inventário, fluxos, permissões, regras de negócio, candidatos, verificador crítico). Citações no formato `arquivo:linha`, com caminhos relativos a `apps/web/src/app` salvo indicação. "a confirmar" = lido no código, não observado em execução.

## 1. Resumo executivo

O sistema tem 16 telas autenticadas e 16 itens de menu. A análise encontrou três unificações viáveis, todas aprovadas **com ressalvas** pelo verificador crítico, e **vários problemas de segurança já existentes** que precisam ser corrigidos antes de reorganizar qualquer tela.

| Processo | Telas antes | Telas depois (já assim) | Unificação |
|---|---|---|---|
| Montar escala + preencher vagas | `/escalas`, `/slots-abertos` | `/escalas` (2 abas) | U1 |
| Aprovar cadastros, escalas e trocas | `/aprovacoes`, aba de aprovação de `/trocas` | `/aprovacoes` (3 abas) | U2 |
| Voluntário: escalas, trocas, disponibilidade | `/minha-escala`, `/trocas`, `/disponibilidade` | `/minha-escala` (3 abas) | U3 (dividida em U3a e U3b) |
| Demais (programas, membros, departamentos, igrejas, configurações, canais, auditoria, histórico, perfil, início) | 10 | 10 | Nenhuma (seção 5.3) |

Telas autenticadas: **16 → 13**. Itens de menu: **16 → 13** (situação atual: 13, ver `packages/domain/src/navigation/menu.ts`). Rotas antigas viram redirects (implementado: `/slots-abertos`, `/trocas`, `/disponibilidade`).

Achados mais importantes, independentes das unificações (a situação atual de cada um está na seção 7):
1. `/escalas` **não tem guard de página**: qualquer usuário logado, inclusive voluntário, recebe programas, nomes e **todos os voluntários ativos com disponibilidades** por URL direta (`escalas/page.tsx:9-27`, `:30-131`).
2. `/aprovacoes` anula o filtro de departamento do gestor por duas chaves `slot` no mesmo objeto (`aprovacoes/page.tsx:78-79`).
3. Não há segregação de função em escalas preliminares nem em trocas: quem gera ou pede pode aprovar (`transactions.ts:3329`, `can.ts:261`, `transactions.ts:2701+`).
4. Várias mensagens da interface prometem notificações que o código não envia (seção 4.4).

## 2. Inventário de telas e rotas

### 2.1 Telas autenticadas (guard real da página): estado ANTES das unificações

> Situação atual: `/escalas` tem guard de página e duas abas (Montagem e Vagas abertas); `/slots-abertos`, `/trocas` e `/disponibilidade` são redirects de servidor (`slots-abertos/page.tsx`, `trocas/page.tsx`, `disponibilidade/page.tsx`); `/aprovacoes` tem 3 abas (Cadastros, Escalas, Trocas) e `/minha-escala` tem 3 (Escalas, Trocas, Disponibilidade). A tabela abaixo descreve o inventário original.

| Rota | Arquivos | Tipo | Perfis no menu | Guard da página |
|---|---|---|---|---|
| `/` | `page.tsx` | consulta + ação | todos; painel de gestão para admin/pastor/ancião/gestor | sessão |
| `/minha-escala` | `minha-escala/page.tsx`, `MinhaEscalaClient.tsx` | consulta + ação | todos | sessão |
| `/trocas` | `trocas/page.tsx`, `TrocasClient.tsx` (697 l.) | fluxo de estados | todos (aba de aprovação p/ gestores) | sessão |
| `/disponibilidade` | `disponibilidade/page.tsx`, `DisponibilidadeClient.tsx` | formulário | todos | sessão |
| `/perfil` | `perfil/PerfilClient.tsx` (~1300 l.) | cadastro próprio | todos | `can('profile:view:own')` |
| `/escalas` | `escalas/page.tsx`, `EscalasClient.tsx` (842 l.) | fluxo multi-etapa | admin, pastor, ancião, gestor | **nenhum** (`isAuthorized` só vai como prop) |
| `/slots-abertos` | `slots-abertos/page.tsx`, `SlotsAbertosClient.tsx` | consulta + ação | admin, pastor, ancião, gestor | `can('assignment:create')`, redirect `/` (`:25-37`) |
| `/programas` | `programas/page.tsx`, `ProgramasClient.tsx` | cadastro | todos veem | sessão; `can('program:create')` só para botões |
| `/membros` | `membros/MembrosClient.tsx` (~1750 l.) | cadastro | admin, pastor, ancião, gestor | `can('member:list')` → `/minha-escala` (`:22-25`) |
| `/departamentos` | `departamentos/DepartamentosClient.tsx` | cadastro | todos veem | sessão ACTIVE |
| `/aprovacoes` | `aprovacoes/page.tsx`, `AprovacoesClient.tsx` | consulta + ação (2 abas) | admin, pastor, ancião, gestor | `registration:approve` ou gestor (`:37-47`) |
| `/historico` | `historico/HistoricoClient.tsx` | consulta (2 abas) | liderança | redirect (`:16-25`) |
| `/igrejas` | `igrejas/IgrejasClient.tsx` | cadastro | admin, pastor | `church:create` |
| `/configuracoes` | `configuracoes/ConfiguracoesClient.tsx` | formulário | admin, pastor | `church:settings:update` |
| `/canais` | `canais/CanaisClient.tsx` | painel | admin | `system:technical:manage` |
| `/auditoria` | `auditoria/AuditoriaClient.tsx` | consulta | admin | `audit:view` |

Públicas: `/login`, `/cadastro`, `/esqueci-senha`, `/redefinir-senha`, `/offline`, `/confirmar/[token]` (token de uso único).

### 2.2 Navegação
- Lista única em `packages/domain/src/navigation/menu.ts:18-188` (16 itens no inventário original; 13 hoje, grupos `meu-espaco`, `gestao`, `administracao`); filtro por perfil em `:199-225`; barra inferior móvel em `:230-257`.
- Componentes: `components/Navbar.tsx`, `MobileBottomNav.tsx`, `ChurchSelector.tsx`. Badges calculados em `layout.tsx:66-131`.
- Não existe `redirects()` em `next.config.ts`; redirects atuais só em `proxy.ts` (login/sessão) e `redirect()` nas páginas.

### 2.3 Rotas de API
Inventário completo no relatório do agente 1; ver seção 4 para as que importam às unificações. Rotas sem consumidor aparente no código web (a confirmar): `auth/token`, `auth/refresh`, `upload`, `departamentos/gestor`, `escalas/pendentes-aprovacao`, `programas` (DELETE).

## 3. Diagramas de fluxo

### 3.1 Atual: gestor monta escala e preenche vagas
```mermaid
flowchart TD
  A[/programas: cria programa/] --> B[Sem link: volta ao menu]
  B --> C[/escalas: escolhe programa de novo/]
  C --> D[Escalar voluntário → Confirmar]
  D --> E[(Assignment PENDING, sem aviso ao voluntário)]
  F[Voluntário desmarca] --> G[Aviso ao gestor com link /slots-abertos]
  G --> H[/slots-abertos: Escalar agora/]
  H --> E
```

### 3.2 Proposto (U1)
```mermaid
flowchart TD
  A[/programas: cria programa/] --> B[Botão Montar escala]
  B --> C[/escalas?programa=ID aba Montagem/]
  C --> D[(Assignment)]
  G[Aviso ao gestor] --> H[/escalas?aba=vagas/]
  H --> D
  X[/slots-abertos antigo/] -. redirect .-> H
```

### 3.3 Atual: aprovações
```mermaid
flowchart LR
  G[Gestor] --> A[/aprovacoes: Cadastros e Escalas/]
  G --> T[/trocas: aba Aprovações/]
  G --> E[/escalas: botão Aprovar rápido/]
```

### 3.4 Proposto (U2)
```mermaid
flowchart LR
  G[Gestor] --> A[/aprovacoes: Cadastros, Escalas, Trocas/]
  G -. atalho mantido .-> E[/escalas: Aprovar rápido/]
  T[/trocas?aba=aprovacoes/] -. redirect .-> A
```

### 3.5 Atual → proposto: voluntário (U3)
```mermaid
flowchart TD
  subgraph Atual
    M1[/minha-escala/] -- Pedir troca, sem escala --> T1[/trocas: primeira escala selecionada/]
    M1 --> P1[/perfil/] --> D1[/disponibilidade/]
  end
  subgraph Proposto
    M2[/minha-escala: abas Escalas, Trocas, Disponibilidade/]
    M2 -- ?aba=trocas&escala=ID --> M2
  end
```

## 4. Matriz de permissões

### 4.1 Antes (relevante às unificações)

| Tela / ação | Admin | Pastor | Ancião | Gestor | Membro | Camada |
|---|---|---|---|---|---|---|
| Ver `/escalas` (página) | ✔ | ✔ | ✔ | ✔ | **✔ (falha)** | nenhuma |
| Atribuir / remover escala | ✔ | ✔ | ✔ | ✔ (seus deptos) | ✘ | backend `can('assignment:create')` (`api/escalas/atribuir/route.ts:42`), `buildAssignmentScopeWhere` (`remover/route.ts:27`) |
| Gerar e aplicar escala automática | ✔ | ✔ | ✔ | ✔ (1º depto) | ✘ | backend |
| Ver `/slots-abertos` | ✔ | ✔ | ✔ | ✔ | ✘ | página + `can()` |
| Aprovar cadastro | ✔ | ✔ | ✔ | ✔ (depto informado) | ✘ | backend (`aprovar/route.ts:38`) |
| Aprovar escala preliminar | ✔ | ✔ | ✔ | ✔ | ✘ | backend `schedule:approve` (`escalas/aprovar/route.ts:52,118,185`) |
| Aprovar troca | ✔ | ✔ | ✔ | ✔ | ✘ | backend dentro da transação `swap:approve` (`transactions.ts:2789`) |
| Pedir / responder / cancelar troca | ✔ | ✔ | ✔ | ✔ | ✔ | backend: dono / alvo (`transactions.ts:2495, 2603, 2969`) |
| Confirmar / desmarcar escala | só a própria | idem | idem | idem | idem | backend: dono (`transactions.ts:328, ~2347`) |
| Disponibilidade | própria | idem | idem | idem | idem | backend `availability:manage:own` |

### 4.2 Depois (U1 + U2 + U3)

| Tela unificada / parte | Quem acessa | Garantia no backend |
|---|---|---|
| `/escalas` (ambas as abas) | admin, pastor, ancião, gestor | **novo guard de página** `can('assignment:create')` por departamento; APIs inalteradas |
| `/aprovacoes` aba Cadastros | quem tem `registration:approve` | `aprovar/rejeitar` inalteradas |
| `/aprovacoes` aba Escalas | quem tem `schedule:approve` | `/api/escalas/aprovar` inalterada |
| `/aprovacoes` aba Trocas | quem tem `swap:approve` | transação inalterada; **visibilidade da aba decidida no servidor** |
| `/minha-escala` abas Escalas, Trocas, Disponibilidade | todos (ações próprias) | verificações de dono inalteradas |

Nenhuma permissão é ampliada. A única mudança de comportamento é **restritiva**: voluntário deixa de abrir `/escalas` por URL.

## 5. Unificações

### 5.1 Aprovadas com ressalvas

**U1: `/slots-abertos` → aba "Vagas abertas" em `/escalas`.** Perfis idênticos (`assignment:create`), mesma entidade (slot), mesma API de atribuição. ~4 campos, 2 abas.
Ressalvas obrigatórias (verificador):
- Guard de página em `/escalas` **antes**, com `can('assignment:create')` por departamento (modelo: `slots-abertos/page.tsx:25-35`), e filtragem dos dados no servidor, não só no cliente. Teste de integração: voluntário recebe redirect.
- `getOpenSlotsWithSuggestions` trata lista vazia de departamentos como "sem filtro" (`transactions.ts:2053`); o novo código não pode calcular `managedDeptIds` sem o guard.
- Carregar sugestões só com `?aba=vagas`. Manter estado entre abas: `SlotsAbertosClient` copia `initialSlots` para `useState` (`:13`) e não reage a `router.refresh()`; `selectedProgramId`, `activeSlotId`, prévia e modais não podem se perder ao trocar de aba.
- Programa inicial deve ser o próximo futuro, não o mais antigo (`EscalasClient.tsx:78`).
- Redirect de página `/slots-abertos` → `/escalas?aba=vagas`. Atualizar: `cron/reminders/route.ts:120`, `swap-and-sub-notifications.ts:216,272`, `app/page.tsx:364`, `revalidatePath('/slots-abertos')` (`page.tsx:213`, `minha-escala/page.tsx:102`), `menu.ts:116-125`, texto de `open-slot-alert.ts:11`. Links já enviados em notificações continuam funcionando pelo redirect.
- Declarar como mudança de comportamento: o Mural A4 deixa de ser alcançável por voluntário.
- Risco: **baixo**.
- **Status: implementada.** `/escalas` tem as abas Montagem e Vagas abertas (`?aba=vagas`); `/slots-abertos` é redirect de servidor com a query preservada; `?programa=ID` pré-seleciona o programa (ID fora do escopo é ignorado) e o padrão é o próximo programa futuro; a aba inicial é Montagem, exceto com `?aba=vagas` ou vaga urgente (parte incompleta em até 7 dias ou com desmarcação; ver `docs/cliques.md`, Decisões); `/programas` ganhou "Montar escala".
- **Mudança de comportamento registrada:** o Mural A4 (botão em `/escalas`) deixa de ser alcançável por voluntário, efeito do guard de página da S1 (`can('assignment:create')`). Quem precisa do mural precisa ser gestor, ancião, pastor ou admin.
- Pendências: a abertura em Vagas sempre que há vaga aberta piorou "Gerar escala automática" em 1 clique e 1 navegação (ver `docs/cliques.md`); a API de programas recorrentes não devolve os IDs criados, então o atalho pós-criação leva a `/escalas` (próximo programa futuro) e não a um programa específico.

**U2: aprovação de trocas passa para `/aprovacoes` (3 abas).** Mesmo público decide as três filas; auditoria e ação de cada aba permanecem separadas. ~8 campos, 3 abas (no limite).
Ressalvas obrigatórias:
- Corrigir antes o spread duplicado `slot` (`aprovacoes/page.tsx:78-79`).
- Extrair uma função única de trocas pendentes por aprovador, usada pela página e por `api/trocas/route.ts`; corrigir nela o caso em que `churchFilter` fica `{}` e não filtra PENDING_MANAGER (`trocas/page.tsx:27-80`, `api/trocas/route.ts:25-80`; raro, a confirmar).
- Visibilidade por aba no servidor (hoje `AprovacoesClient.tsx:325-345` renderiza as duas abas para todos), com teste de matriz por perfil.
- Badge `pending-approvals` (`layout.tsx:96-101`) e card da home (`app/page.tsx:416`) hoje contam só cadastros; passar a somar os três tipos respeitando o escopo.
- Deep link: o card da home leva a `/trocas` (`page.tsx:378`), que hoje abre na aba de aprovação para gestores. Apontar para `/aprovacoes?aba=trocas`; `/trocas` puro continua abrindo "Recebidas".
- Portar fielmente a rejeição com motivo e o estado otimista (`TrocasClient.tsx:235-262`).
- Decisão de segregação (6.1) **antes** de implementar a aba.
- Risco: **médio**.

**U3: `/trocas` (voluntário) e `/disponibilidade` → abas de `/minha-escala`.** Sempre o mesmo usuário agindo sobre as próprias escalas; sem aprovação envolvida. Dividida em:
- **U3a (Trocas)**, depois da U2 (`TrocasClient` perde a aba de aprovação). **Concluída**: aba Trocas em `/minha-escala` (`?aba=trocas`, sub-aba `?sub=solicitadas`), `?escala=ID` validado no servidor, `/trocas` é redirect com a query preservada, item de menu removido e selo de trocas recebidas somado ao de "Minha escala". Todos os perfis acessam a aba para as próprias trocas; o backend segue sendo a garantia.
- **U3b (Disponibilidade)**, menor risco, pode ir por último ou antes.
Ressalvas:
- Extrair as server actions duplicadas (`page.tsx:164-220`, `minha-escala/page.tsx:51-103`, já divergentes: só uma revalida `/minha-escala`) e tornar `actorId` obrigatório em `declineWithAutoSubstitution`, que hoje só checa o dono se `actorId` vier (`transactions.ts:2347`). `confirmAssignmentWithAudit` já exige (`:315`). Ajustar testes que chamam sem ator.
- `?escala=ID` é conveniência de interface: validar que o ID pertence ao usuário e está em `myFutureAssignments`, senão ignorar. O backend continua sendo a garantia (`transactions.ts:2495, 2500`). Hoje "Pedir troca" é só um `Link href="/trocas"` (`MinhaEscalaClient.tsx:240`).
- Carregar dados de cada aba só quando ativa (`potentialTargets` é pesado).
- Menu/testes: `menu.ts:30-52` e `hierarchy-and-roles.test.ts:377-378` exigem `/trocas` e `/disponibilidade` no menu do voluntário; atualizar. Para admin, pastor e ancião `minha-escala` não está na barra inferior (`menu.ts:206-217`): decidir (6.4).
- Redirects com `?aba` preservado. Atualizar `PerfilClient.tsx:460`, notificação `swap-and-sub-notifications.ts:317` (já em circulação), card da home e `e2e/auth-guard.spec.ts:10` (continua válido, a confirmar).
- Teste de IDOR: confirmar/desmarcar escala alheia continua gerando auditoria `DENIED`.
- Risco: **baixo a médio**.

### 5.2 Rejeitadas
Nenhuma proposta foi rejeitada integralmente; U3 foi dividida.

### 5.3 Não unificar
| Candidato | Motivo |
|---|---|
| `/programas` dentro de `/escalas` | Perfis diferentes: todos veem programas, só liderança monta escalas. Apenas criar o botão "Montar escala" com `?programa=ID` |
| `/membros` + `/departamentos` | Escopos e perfis diferentes; a regra já é única no servidor (`/api/departamentos/membros`). Reutilizar o componente de vínculo |
| Mudar status PENDING→ACTIVE em `/membros` vs `/aprovacoes` | Decisão de produto, não unificação (6.5) |
| `/igrejas` + `/configuracoes` | `/igrejas` tem ~15 campos; permissões diferentes (`church:create` vs `church:settings:update`); `ChurchSettings` é singleton sem escopo de igreja (a confirmar se intencional) |
| `/historico` + `/auditoria` | Públicos e dados diferentes (liderança × admin). Compartilhar só filtro e CSV |
| `/confirmar/[token]` com telas logadas | Rota pública por token. Só compartilhar lógica de servidor |
| Gerar e aprovar escala na mesma tela | Segregação de função (RF-08). Atalho "Aprovar" que já existe em `/escalas` permanece como está |
| `/canais`, `/auditoria`, `/perfil` | Admin-only / escopo próprio, sem sobreposição |

## 6. Riscos, dúvidas e decisões que dependem de você

### Decisões
1. **Segregação de função (bloqueia U2).** Pastor/Ancião geram escala em `PENDING_APPROVAL` e também têm `schedule:approve` (`can.ts:261`); `Assignment` não registra quem gerou. Em trocas, o aprovador pode ser o solicitante ou o alvo. Opções: (a) só sinalizar na UI, (b) bloquear no backend (muda regra de negócio, fora desta fase), (c) manter como está. Recomendação: (a) agora, (b) como tarefa separada.
2. **Escopo do trabalho de segurança:** corrigir os achados da seção 7 em PRs próprios **antes** das unificações (recomendado) ou junto delas?
3. **Ordem:** aceita a ordem `segurança → U1 → U2 → U3b → U3a`?
4. **Menu do voluntário e da liderança:** com U3, "Trocas" e "Disponibilidade" saem do menu; admin/pastor/ancião não têm "Minha escala" na barra inferior. Manter como está, ou incluir "Minha escala" no "Mais"?
5. **`/membros` alterar status para ACTIVE:** manter, ou direcionar para `/aprovacoes`? (Hoje ignora o fluxo de aprovação com departamento.)
6. **Notificações ausentes** (7.4): faz parte desta iniciativa ou fica fora?
7. **Valores de [X] e [Y]:** usei X=12 campos e Y=3 seções como limites. Confirme ou ajuste.

### Riscos
- Estado perdido ao trocar de aba (U1, U3) e telas grandes carregando dados desnecessários.
- Links em notificações já enviadas: cobertos por redirects, que devem ficar permanentes.
- Testes que dependem do menu atual (`hierarchy-and-roles.test.ts`, `layout-navegacao.spec.ts`, `registration-approval.spec.ts`, `trocas-aprovar-authz.test.ts`).

## 7. Pré-requisitos de segurança (independentes da reorganização)

> Situação em 13/12/2026: os achados são do inventário original. A coluna "Situação" cita o teste que cobre a correção quando existe; "não reverificado" = não conferido nesta revisão (conferir antes de dar como aberto ou fechado).

| # | Achado | Evidência | Gravidade | Situação |
|---|---|---|---|---|
| S1 | `/escalas` sem guard: vaza programas, atribuições e voluntários com disponibilidades a qualquer logado | `escalas/page.tsx:9-131` | Alta | Corrigido (guard em `escalas/page.tsx`; `escalas-guard.test.ts`, `escalas-abas-page.test.tsx`) |
| S2 | Filtro de departamento do gestor anulado em `/aprovacoes` | `aprovacoes/page.tsx:78-79` (padrão semelhante em `app/page.tsx:144-145`) | Alta | Corrigido (`aprovacoes-escopo.test.ts`, `approvals-scope.test.ts`) |
| S3 | Relatórios: gestor com 2+ departamentos pode ver tudo (CSV inclui e-mail) | `relatorios/participacao/route.ts:74-77`, `historico-escalas/route.ts:77-79` (a confirmar) | Alta | Corrigido (`relatorios-escopo-gestor.test.ts`) |
| S4 | `POST /api/programas` não valida o `departmentId` dos slots; gestor pode criar/excluir fora do seu escopo | `programas/route.ts:29,49-62` (a confirmar) | Alta | Corrigido (`programas-escopo-departamento.test.ts`) |
| S5 | Gestor define papel MANAGER via `department:member:add/update`, contornando `manager:assign` | `can.ts:348-355`, `departamentos/membros/route.ts:44,115` (a confirmar se intencional) | Alta | Corrigido (`departamentos-membros-papel-gestor.test.ts`) |
| S6 | `PUT /api/membros` sem hierarquia sobre o alvo; `departmentUpdates` sem checar escopo | `membros/route.ts:98-107`, `transactions.ts:3970-4072` (a confirmar com teste) | Alta | Corrigido (`membros-put-hierarquia.test.ts`) |
| S7 | `declineWithAutoSubstitution` só valida dono se `actorId` vier | `transactions.ts:2347` | Média | Corrigido (`actorId` obrigatório; `assignment-actions.test.ts`) |
| S8 | `getSession` não revalida `status` no banco (rotas que só usam sessão) | `auth-service.ts:159-246` | Média (a confirmar) | Corrigido (`session-status-revalidation.test.ts`) |
| S9 | Aprovar cadastro não exige `PENDING`; reaprovar rebaixa gestor a membro; rejeitar sem checar status | `aprovar/route.ts:50-74`, `rejeitar/route.ts` | Média | Corrigido (`api/aprovacoes/aprovar/route.ts` exige `PENDING`; `aprovacoes-cadastro-authz.test.ts`) |
| S10 | `vincular-anciao` sem validar alvo; reativa conta | `vincular-anciao/route.ts:61-71` | Média | Não reverificado |
| S11 | Troca de igreja do Pastor sem vínculo falha aberta | `auth-service.ts:554` | Média | Corrigido (`switch-church-fail-closed.test.ts`) |
| S12 | Token de confirmação não valida estado da escala (link para `PENDING_APPROVAL` contorna a aprovação) | `transactions.ts:639-741, 848-975` (a confirmar) | Média | Não reverificado |
| S13 | Importar/exportar membros aparecem para pastor/ancião, mas só admin tem permissão (403) | `MembrosClient.tsx:609-630`, `can.ts:135-144` | Baixa | Corrigido na interface (botões só com `member:import`, `MembrosClient.tsx:62`) |
| S14 | `/canais` "Executar agora" chama cron sem Bearer (provável 401 em produção) | `CanaisClient.tsx:109-111` | Baixa | Não reverificado |

### 7.4 Notificações que a UI promete e o código não envia
Atribuição manual; aprovação de escala preliminar (mensagem "Notificações liberadas", `escalas/aprovar/route.ts:76`); troca aceita/rejeitada/aberta/cancelada e gestor não avisado de `PENDING_MANAGER`; "avisos" a líderes de programa recorrente são só linhas de auditoria. Recuperação de senha não entrega o link (apenas `console.log` em dev, `forgot-password/route.ts:44-50`) e membros criados manualmente ou por planilha não recebem convite (a confirmar se existe envio externo).

### 7.5 Regras implícitas relevantes às telas unificadas
- "Vaga aberta" tinha 4 definições diferentes (cron, painel, home, `/escalas`). **Resolvido na camada web:** `apps/web/src/lib/vagas-abertas.ts` é o critério único (o que resta em `transactions.ts` está em `docs/tech-debt.md`).
- Dia preferido é bloqueio duro no servidor (`transactions.ts:136-158`); a tela só avisava. **Resolvido:** a opção fora do dia preferido vem desabilitada em `/escalas`.
- Select de voluntários em `/escalas` ignora a função da parte; trocas considera. **Decisão: manter** (registrado em `docs/tech-debt.md`).
- Geração automática ignora em silêncio escalas que ficaram inválidas (`transactions.ts:3357-3416`). **Parcial:** a rota passou a informar "N não aplicada(s)"; o motivo de cada uma depende de mudar a transação (`docs/tech-debt.md`).
- `docs/tech-debt.md` item 1 (unicidade de Assignment) estava desatualizado: a constraint já existe (`schema.prisma:305`). **Corrigido:** o item saiu da tabela.

## 8. Plano de implementação (etapas pequenas e reversíveis)

> Situação em 13/12/2026: etapas 0 a 7 implementadas (U1, U2, U3b e U3a, com redirects e testes); a etapa 4 virou apenas sinalização de autoria (seção 10). Pendente: etapa 8 (menus temáticos), que aguarda aprovação.

Cada etapa = um PR, testes verdes (`pnpm test`, `pnpm typecheck`, `pnpm test:e2e:smoke`), reversível por `git revert`. Sem alterar schema, migrations ou contratos de API.

| Etapa | Conteúdo | Dependência | Reversão |
|---|---|---|---|
| 0 | Corrigir S1, S2 (e S7) com testes de matriz de perfis | — | revert do PR |
| 1 | Extrair server actions de confirmar/desmarcar para módulo único, `actorId` obrigatório | 0 | revert |
| 2 | **U1:** aba "Vagas abertas" + redirect + atualização de links/notificações/menu/testes | 0 | restaurar rota e item de menu |
| 3 | Extrair `getPendingSwapsForApprover` e corrigir o filtro vazio | 0 | revert |
| 4 | Decisão de segregação (6.1) e, se aprovada, sinalização na UI | decisão | revert |
| 5 | **U2:** aba Trocas em `/aprovacoes`, badge somado, redirect de `/trocas?aba=aprovacoes` | 3, 4 | revert |
| 6 | **U3b:** Disponibilidade em `/minha-escala` + redirect | 1 | revert |
| 7 | **U3a:** Trocas em `/minha-escala` com `?escala=ID` + redirect | 1, 5 | revert |
| 8 | Fase 3: menus temáticos (`docs/proposta-menus.md`) | unificações aprovadas | revert |

Em todas as etapas: redirects de página (`redirect()`), não só de menu; testes cobrindo permissão por perfil (admin, pastor, ancião, gestor, membro) e redirecionamento das rotas antigas; revalidatePath e badges atualizados.

## 9. Apêndice: números

- Telas autenticadas: 16 → 13.
- Itens de menu: 16 → 13 (saem `slots-abertos`, `trocas`, `disponibilidade`).
- Rotas antigas com redirect: `/slots-abertos`, `/trocas`, `/disponibilidade` (e `/trocas?aba=aprovacoes`).
- Rotas de API alteradas: 0. Schema/migrations: 0.

## 10. Decisões registradas pelo responsável (pós-aprovação)

- Aprovações: manter abas (aba inicial é a primeira com pendência).
- Navegação da liderança: barra inferior com Início, Montar escalas, Aprovações e Minha escala (opção A).
- Segregação de função: apenas sinalizar autoria própria na interface; bloquear no backend fica fora desta fase.
- Notificações ausentes: entram na iniciativa (concluído).
- Remoção de gestor do departamento: **somente Pastor ou Ancião** (e Admin, por hierarquia). Um gestor não remove outro gestor. Correção no backend e na interface.
- Rejeição de escala **preliminar** não notifica ninguém; só a escala **definitiva** gera aviso. O comportamento atual está correto.
- Mudança de status para ACTIVE em `/membros`: sem ação. Somente usuários ativos entram em aprovações e escalas. Conferido no código: a geração automática ignora candidato não `ACTIVE` (`applyAutoScheduleWithLock`) e as sugestões de vaga só consideram `status: 'ACTIVE'` (`getOpenSlotsWithSuggestions`). Não conferido nesta revisão: aprovação de escala e de troca com usuário não ativo.

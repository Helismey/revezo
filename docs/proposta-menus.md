# Proposta de menus por tema

> Status: **implementada** (grupos por tema, rótulos novos e "Mais" agrupado no desktop e no celular). Decisão de implementação: a barra principal do desktop continua plana, com os itens principais como link direto (1 clique); os temas aparecem como títulos no painel "Mais" e na folha do celular. Submenus por grupo no desktop **não** foram implementados porque acrescentariam +1 clique a fluxos medidos em `docs/cliques.md` (por exemplo Minha escala e Montar escalas); ficam como decisão pendente na seção 7. A barra inferior do gestor com Aprovações foi mantida (extensão da decisão 2-A).
> Premissas: estrutura após U1, U2, U3a e U3b (13 itens, ver `docs/analise-fluxos.md`) e decisão 2-A (liderança com "Minha escala" na barra inferior).
> Fonte atual dos menus: `packages/domain/src/navigation/menu.ts:18-188` (13 itens depois de U1, U2, U3a e U3b; eram 16; grupos `meu-espaco`, `gestao`, `administracao`).

## 1. Regras

- Máximo de **5 itens por grupo** (valor de [N] proposto por mim; hoje o maior grupo teria 3). Ajuste se preferir outro.
- Um item só aparece se o perfil tiver ao menos uma permissão útil dentro dele. Um grupo sem itens visíveis não aparece.
- A visibilidade continua vindo de `can()` e de `getAuthorizedMenuItems`; o menu nunca é a barreira de segurança. Cada página e cada API mantém o guard no servidor.
- Nomes na linguagem do usuário, não nos nomes das tabelas.

## 2. Estrutura proposta

| Grupo | Item no menu | O que abre | Quem vê (útil) |
|---|---|---|---|
| **Meu espaço** | Início | `/` | todos |
| | Minha escala | `/minha-escala` (abas Escalas, Trocas, Disponibilidade) | todos |
| | Meu perfil | `/perfil` | todos |
| **Escalas** | Programação | `/programas` (consulta para todos; criar para liderança) | todos |
| | Montar escalas | `/escalas` (abas Montagem, Vagas abertas) | admin, pastor, ancião, gestor |
| | Aprovações | `/aprovacoes` (abas Cadastros, Escalas, Trocas; badge de pendências) | quem tem ao menos uma das três permissões de aprovação |
| **Pessoas** | Equipe e voluntários | `/membros` | admin, pastor, ancião, gestor |
| | Departamentos | `/departamentos` | todos veem; gerir só liderança |
| **Relatórios** | Histórico e relatórios | `/historico` | admin, pastor, ancião, gestor |
| | Registro de auditoria | `/auditoria` | admin |
| **Administração** | Congregações | `/igrejas` | admin, pastor |
| | Configurações | `/configuracoes` | admin, pastor |
| | Canais de envio | `/canais` | admin |

Total: 13 itens em 5 grupos (3, 3, 2, 2 e 3 itens).

## 3. Mapeamento antigo → novo

| Antes (item e rota) | Depois | Observação |
|---|---|---|
| Início `/` | Meu espaço › Início | igual |
| Minha escala `/minha-escala` | Meu espaço › Minha escala | passa a ter 3 abas |
| Trocas `/trocas` | Meu espaço › Minha escala, aba Trocas | `/trocas` redireciona para `/minha-escala?aba=trocas` (query preservada) |
| Disponibilidade `/disponibilidade` | Meu espaço › Minha escala, aba Disponibilidade | redirect para `/minha-escala?aba=disponibilidade` |
| Meu perfil `/perfil` | Meu espaço › Meu perfil | igual |
| Escalas `/escalas` | Escalas › Montar escalas | rótulo "Escalas" vira "Montar escalas" para distinguir de "Minha escala" |
| Vagas abertas `/slots-abertos` | Escalas › Montar escalas, aba Vagas abertas | redirect para `/escalas?aba=vagas`; badge `open-slots` passa para "Montar escalas" |
| Programas `/programas` | Escalas › Programação | "Programação de Cultos" já é o título da tela |
| Aprovações `/aprovacoes` | Escalas › Aprovações | ganha a aba Trocas; o badge soma cadastros, escalas e trocas dentro do escopo do usuário |
| Membros `/membros` | Pessoas › Equipe e voluntários | título já usado na tela |
| Departamentos `/departamentos` | Pessoas › Departamentos | igual |
| Histórico `/historico` | Relatórios › Histórico e relatórios | igual |
| Auditoria `/auditoria` | Relatórios › Registro de auditoria | só admin |
| Igrejas `/igrejas` | Administração › Congregações | nome já usado na tela |
| Configurações `/configuracoes` | Administração › Configurações | igual |
| Canais `/canais` | Administração › Canais de envio | igual |

Nenhuma rota é removida sem redirect. Links de notificações já enviadas continuam válidos pelos redirects.

## 4. O que cada perfil vê

| Grupo | Voluntário | Gestor | Ancião | Pastor | Admin |
|---|---|---|---|---|---|
| Meu espaço | Início, Minha escala, Meu perfil | idem | idem | idem | idem |
| Escalas | Programação | Programação, Montar escalas, Aprovações | idem | idem | idem |
| Pessoas | Departamentos | Equipe e voluntários, Departamentos | idem | idem | idem |
| Relatórios | (grupo oculto) | Histórico | Histórico | Histórico | Histórico, Auditoria |
| Administração | (oculto) | (oculto) | (oculto) | Congregações, Configurações | Congregações, Configurações, Canais |

Observação a confirmar: hoje `church:settings:update` e `church:create` aparecem para admin e pastor, e o relatório marcou ancião sem acesso a Configurações. A tabela segue o `can()` atual.

## 5. Navegação

- **Desktop (implementado):** a barra superior segue plana e mostra, como link direto, os itens principais que cabem na largura; o excedente vai para "Mais", agrupado pelos títulos dos temas. Proposta original (não implementada): a barra mostrar os grupos, com submenu nos que têm vários itens e badge somado.
- **Barra inferior (celular):**
  - Admin, pastor e ancião: Início, Escalas (Montar escalas), Aprovações (badge), Minha escala. "Membros" passa para "Mais" (decisão 2-A).
  - Gestor: proposta de Início, Minha escala, Montar escalas e Aprovações. É extensão da decisão 2-A, a confirmar.
  - Voluntário: Início, Minha escala, Programação (inalterada).
- **"Mais" (implementado):** o painel do desktop e a folha inferior do celular mostram os itens agrupados pelos títulos dos grupos, em vez de uma lista plana. Grupo sem itens visíveis não aparece.

## 6. Implementação (após aprovação)

1. Estender `menu.ts` com os novos grupos (`meu-espaco`, `escalas`, `pessoas`, `relatorios`, `administracao`), os novos rótulos e o remapeamento de `href`, `badge` e `placement`.
2. Ajustar `getAuthorizedMenuItems` para esconder grupos vazios e `getMobileNavigation` para as barras por perfil acima.
3. Atualizar `Navbar.tsx` (submenus por grupo) e `MobileBottomNav.tsx` (folha agrupada), mantendo o `ICON_MAP` completo nos dois (hoje `Church` falta no móvel).
4. Testes: matriz de menu por perfil (voluntário, gestor, ancião, pastor, admin), grupos vazios ocultos, redirects das rotas antigas com query preservada, e atualização de `hierarchy-and-roles.test.ts`, `menu-and-theme.test.ts` e `e2e/layout-navegacao.spec.ts`.
5. Etapa reversível: apenas apresentação; sem mudança de permissão, API ou schema.

## 7. Decisões que dependem de você (implementado com as propostas acima como padrão)

1. Aprova o máximo de 5 itens por grupo e os cinco grupos acima?
2. Os rótulos ("Montar escalas", "Programação", "Equipe e voluntários", "Registro de auditoria", "Canais de envio") estão na linguagem certa para a igreja?
3. A barra inferior do gestor com Aprovações (extensão da decisão 2-A) vale?
4. Submenus por grupo no desktop: implementada a barra plana com "Mais" agrupado, para não perder cliques. Se preferir submenus, o custo medido é +1 clique em Minha escala, Montar escalas e Aprovações; é uma mudança só de apresentação em `Navbar.tsx`.

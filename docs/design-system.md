# Design system

Linguagem visual inspirada em interfaces de reserva claras e espaçosas (referência: DESIGN-airbnb), adaptada ao Revezo. Fonte da verdade dos tokens: `apps/web/src/app/globals.css` e `apps/web/tailwind.config.ts`.

## Decisões

| Tema | Decisão | Motivo |
|---|---|---|
| Cor de destaque | Uma só: `--color-primary`, definida por igreja em runtime | Identidade de cada igreja; a marca de referência (Rausch) não foi adotada |
| Neutros | Texto `#222`, corpo `#3F3F3F`, apoio `#6A6A6A`, fundo branco, linhas `#DDD` e `#EBEBEB` | Contraste alto e visual limpo |
| Borda de campos | `--color-field-border: #80868D` mantida | Contraste de 3:1 exigido para componentes de interface (WCAG 1.4.11); o cinza claro da referência não passa |
| Tipografia | Inter Variable hospedada (`@fontsource-variable/inter`), sem `next/font/google` | Sem dependência de rede no build (eliminou o flake de CI) e sem requisição a terceiros; a fonte Cereal da referência é proprietária e não foi adotada |
| Sombra | Uma só: `shadow-card` | Menos ruído visual |
| Raios | `rounded-control` 8px, `rounded-surface` 14px, `rounded-sheet` 32px | Hierarquia simples |
| Largura | `max-w-page` 1280px | Layout de página única |
| Navegação | Barra superior de 80px com abas no desktop; barra inferior com folha arredondada no celular | Sem barra lateral |
| Textos pequenos | Cor da igreja não é usada em texto pequeno; usa-se `text-ink` | A cor configurável pode não atingir contraste AA |
| Tom | Sem exclamações nem emoji na interface | Regra de redação (pt-BR) |

Regra: cores da igreja passam por verificação de contraste AA; se falhar, avisar e sugerir ajuste. Botões primários usam `on-primary` calculado para manter o contraste.

## Tokens

| Categoria | Tokens |
|---|---|
| Cor | `primary`, `ink`, `body`, `ink-muted`, `bg`, `surface`, `surface-soft`, `surface-strong`, `line`, `line-soft`, `field-border`, `success`, `danger`, `warning`, `info` |
| Tipografia | Inter Variable; escala 12, 14, 16, 20, 24, 32; corpo mínimo de 14px |
| Espaçamento | Múltiplos de 4px; `section` 64px |
| Alvo de toque | `min-h-touch` e `min-w-touch` de 48px |
| Movimento | 150 a 200ms, ease-out |

## Classes de componente (`@layer components`)

| Grupo | Classes |
|---|---|
| Botões | `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-sm`, `.btn-pill`, `.btn-icon` |
| Campos | `.field-label`, `.input`, `.field-error` |
| Superfícies | `.card`, `.card-hover`, `.panel-soft`, `.divider` |
| Navegação | `.tab` (reage a `aria-selected` e `aria-current`) |
| Status | `.badge`, `.badge-soft`, `.badge-count` |
| Camadas | `.menu-panel`, `.scrim` |
| Texto | `.page-title`, `.section-title`, `.meta-text` |

Telas novas devem usar essas classes em vez de utilitários soltos. `ActionSubmitButton` assume `btn btn-primary` quando o chamador não passa classe `btn*`.

## Componentes

| Componente | Variantes | Estados | Acessibilidade |
|---|---|---|---|
| Button | primário, secundário, fantasma, perigo | padrão, hover, foco, desabilitado, carregando | role button, Enter/Espaço |
| Input | texto, telefone, e-mail, data | padrão, foco, erro, desabilitado | label associado, erro anunciado |
| Badge de status | Pendente, Confirmado, Aberto, Recusado | fixo | texto além da cor |
| Card de escala | compacto, detalhado | padrão, aberto, conflito | ordem de leitura lógica |
| Modal | padrão, destrutivo | aberto | foco preso, Esc fecha |
| Calendário | mês em dias circulares com ponto | dia com escala, dia com vaga aberta | navegação por teclado; eventos listados no modal do dia |
| Toast | sucesso, aviso, erro | visível | aria-live polite |
| Empty state | por tela | fixo | texto claro com ação |

## Pendências conhecidas

- Abas de Trocas e Histórico têm `role=tab` sem navegação por setas.
- `confirm()` nativo ainda é usado em Aprovações e Canais.
- `components/Icons.tsx` não exporta a lupa; `MembrosClient` importa direto de `@phosphor-icons/react`.
- Validação visual em navegador e e2e do Playwright não foram executadas na integração.

## Auditoria (checklist)

- [ ] Nenhuma cor, espaçamento ou fonte hardcoded
- [ ] Todos os componentes com estados e foco visível
- [ ] Alvos de toque de 48px
- [ ] Nomes consistentes entre componentes

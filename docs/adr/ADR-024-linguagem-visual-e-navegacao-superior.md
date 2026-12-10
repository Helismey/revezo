# ADR-024: Linguagem visual com tokens e classes de componente, navegação superior e fonte hospedada

**Status:** Aceita | **Data:** 2026-12-10 | **Substitui parcialmente:** `docs/design/direcao-visual.md` (fontes e menu lateral) | **Detalhes:** `docs/design-system.md`

## Contexto
A interface usava utilitários Tailwind soltos em cada tela, duas fontes carregadas por `next/font/google` (Bricolage Grotesque e Public Sans) e barra lateral no desktop. O build falhava de vez em quando ao baixar a fonte, e o visual variava de tela para tela. Foi pedido alinhar tudo a um design de referência (estilo de plataformas de reserva: espaçoso, claro, uma cor de destaque).

## Decisão
1. **Tokens e classes de componente** em `apps/web/src/app/globals.css` (bloco `@theme`; o `tailwind.config.ts` foi removido no Tailwind 4): `.btn*`, `.input`, `.card`, `.tab`, `.badge*`, `.menu-panel`, `.page-title` e afins. Telas novas usam essas classes, não utilitários ad hoc.
2. **Cor de destaque única e configurável por igreja** (`--color-primary`). A cor de marca da referência não foi adotada, porque a identidade vem de cada igreja.
3. **Borda de campo `#80868D` mantida** (contraste mínimo de 3:1, WCAG 1.4.11); o cinza mais claro da referência não passa.
4. **Fonte Inter Variable hospedada** (`@fontsource-variable/inter`), sem `next/font/google`: sem rede no build, sem requisição a terceiros. A fonte proprietária da referência não foi adotada.
5. **Uma sombra** (`shadow-card`), raios `rounded-control` 8px, `rounded-surface` 14px, `rounded-sheet` 32px, largura `max-w-page` 1280px, alvo de toque de 48px.
6. **Navegação:** barra superior de 80px com abas no desktop (excedente no menu "Mais", com 5, 4 ou 2 abas visíveis conforme a largura do contêiner da barra, que tem no máximo 1280px; a contagem não usa a largura da janela, pois em telas largas as abas transbordavam e cobriam o logotipo) e barra inferior com folha arredondada no celular. Sem barra lateral.
7. **Texto pequeno não usa a cor da igreja** (usa `text-ink`), pois uma cor configurável pode não atingir contraste AA.
8. **Tom:** sem exclamações nem emoji na interface; os testes e2e foram ajustados a isso.

## Alternativas avaliadas
- **Manter `next/font/google`:** descartada; causou falhas intermitentes de build.
- **Adotar a paleta de marca da referência:** descartada; apaga a identidade de cada igreja.
- **Medir a largura real das abas para decidir o excedente:** adiada; a contagem por largura do contêiner (observada com `ResizeObserver`) evita sobreposição com custo menor.

## Consequências
- **Mais fácil:** mudar o visual em um lugar; menos variação entre telas; build sem dependência de rede para fontes.
- **Efeito visível:** o calendário em dias circulares com ponto mostra os eventos só no modal do dia (também em Programas).
- **Pendente:** abas de Trocas e Histórico sem navegação por setas; `confirm()` nativo em Aprovações e Canais; lupa importada direto de `@phosphor-icons/react` em `MembrosClient`.
- **Validação:** 54 testes e2e (desktop e celular) e 19 telas sem erro de console; a conferência visual em dados reais ainda depende de uma igreja com conteúdo.

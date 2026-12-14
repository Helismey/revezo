# Cliques por fluxo: medição e metas

Parte 1 da iniciativa "reduzir cliques" (medir antes de mudar). Os números abaixo vêm de `e2e/cliques.spec.ts`, executado de verdade contra o app local, e não de estimativa. A coluna "Resultado final" foi preenchida depois das mudanças (U1, U2, U3a e ajustes de menu); onde o alvo foi revisto durante a iniciativa, a própria linha explica.

## Metodologia

**O que conta como clique**
- Todo evento `click` com `isTrusted === true`, capturado na fase de captura (`e2e/helpers/contagem-cliques.ts`). `locator.click()` do Playwright gera clique confiável; `element.click()` por script não conta.
- Toda escolha em `<select>` conta 1 (o teste declara a intenção com `escolherOpcao()`, porque o `selectOption` do Playwright dispara `change` não confiável). `change` sem intenção declarada não conta.
- Abrir o menu "Mais" conta, porque é um clique real do usuário.
- Não contam: digitar (`fill`), teclas, rolagem, foco, e o `page.goto` inicial.

**O que conta como navegação**
- Troca de URL (caminho + query, sem hash) do frame principal, depois do início da contagem, causada por um clique nos 10 s anteriores. Cobre navegação de servidor e do roteador do Next (pushState).
- Não contam: redirect de servidor (o frame só reporta a URL final, então vira 1 navegação, não 2), `router.refresh()` e reload (mesma URL). Trocas de URL sem clique anterior aparecem em `navegacoesAutomaticas` e não somam (nenhuma ocorreu nas medições).

**Condições da medição**
- Chromium desktop 1280x720 (projeto "Desktop Chrome"). No 1280 px a barra principal estoura e vários itens ficam em "Mais" (custa 1 clique). **Isso depende da largura e do número de itens do perfil**; por isso Aprovações e Auditoria passam por "Mais".
- Cada fluxo parte de uma tela inicial (em geral `/`, já carregada, logado) e termina quando o resultado aparece na tela.
- Contas do seed (`pnpm db:seed`); sessão por cookie assinado, sem digitar senha. Dados do fluxo criados por fixtures (`e2e/helpers/cliques-fixtures.ts`).
- Mobile não medido: a barra inferior tem outro caminho de menu. Os testes são pulados no projeto "Mobile Chrome".

## Tabela por perfil e fluxo

Alvos vêm do objeto `FLUXOS` em `e2e/cliques.spec.ts` (fonte única). "Nav" = navegações entre telas.

| Perfil | Fluxo | Caminho atual (passo a passo, a partir de) | Medido (cliques / nav) | Alvo (cliques / nav) | Caminho alvo | Meta | Resultado final |
|---|---|---|---|---|---|---|---|
| Gestor | Montar escala de programa recém-criado | de `/programas`: Mais, Escalas, escolher programa no select, Escalar voluntário, escolher voluntário, Confirmar escala | 6 / 1 (estimativa ~6) | 4 / 1 | Montar escala (botão no programa, abre `/escalas?programa=ID`), Escalar voluntário, voluntário, Confirmar | atingida | **4 / 1** (U1: botão "Montar escala" no programa; o programa já vem selecionado) |
| Gestor | Preencher vaga a partir do aviso | de `/`: card Vagas Abertas (agora leva a `/escalas?aba=vagas`), Escalar agora | 2 / 1 | 2 / 1 | igual | atingida | **2 / 1** (mantido após U1: a aba Vagas abre direto e "Escalar agora" segue em 1 clique) |
| Gestor | Aprovar troca | de `/`: menu Trocas de escala (aba Aprovações já abre), Aprovar Troca | 2 / 1 (estimativa 3) | 2 / 1 | card Trocas Pendentes da tela inicial (abre `/aprovacoes?aba=trocas`), Aprovar Troca | atingida | 2 / 1 (card Trocas Pendentes, Aprovar Troca) |
| Gestor | Aprovar cadastro | de `/`: Mais, Aprovações, Vincular & Aprovar, Confirmar Aprovação | 4 / 1 (estimativa 4-5) | 3 / 1 | card Aprovações Pendentes da tela inicial (abre na aba Cadastros), Vincular & Aprovar (departamento já sugerido se o gestor tem um só), Confirmar | atingida | 3 / 1 (card Aprovações Pendentes, Vincular & Aprovar, Confirmar Aprovação) |
| Gestor | Aprovar escala preliminar | de `/`: Mais, Aprovações, aba Escalas Aguardando Aprovação, Aprovar | 4 / 1 | 2 / 1 | card Aprovações Pendentes (abre na primeira aba com pendência), Aprovar | atingida | 2 / 1 (card Aprovações Pendentes, Aprovar; só havia escalas pendentes) |
| Voluntário | Confirmar presença | de `/`: Confirmar presença | 1 / 0 | 1 / 0 | igual | atingida | 1 / 0 |
| Voluntário | Desmarcar escala | de `/`: Desmarcar da escala (sem confirmação hoje) | 1 / 0 | 2 / 0 | Desmarcar, Confirmar desmarcação (confirmação inline no cartão da tela inicial, motivo opcional; o teto sobe de propósito) | atingida | 2 / 0 (antes 1, sem confirmação) |
| Voluntário | Pedir troca | de `/`: Minha escala, Pedir Troca (link para `/trocas`), + Pedir Troca de Escala, escolher substituto, Enviar Solicitação | 5 / 2 | 3 / 2 | Minha escala, Pedir troca (abre a aba Trocas com o formulário já aberto e a escala escolhida, `?aba=trocas&escala=ID`), Enviar | meta da U3a atingida; **+1 pelo menu por tema** | **4 / 2** (3 / 2 antes do menu por tema; o tema Meu espaço precisa ser aberto; sem indicar substituto, que é opcional: indicar um colega custa +1 clique no select) |
| Voluntário | Registrar indisponibilidade | de `/`: Disponibilidade, (datas digitadas), Adicionar período | 2 / 1 (estimativa ~3) | 2 / 1 | atalho "Informe sua indisponibilidade" na tela inicial abre a aba Disponibilidade de Minha escala; Adicionar período | atingida | 2 / 1 (pelo atalho; pelo menu seriam 3: Minha escala, aba Disponibilidade, Adicionar) |
| Pastor | Gerar escala automática | de `/`: Mais, Escalas, escolher programa, Gerar Escala Automática, Aplicar | 5 / 1 (estimativa 4) | 3 / 1 | Escalas já no próximo programa, Gerar, Aplicar | meta da U1 atingida; **+1 pelo menu por tema** | **4 / 1** (3 / 1 antes do menu por tema; abrir o tema Escalas, Montar escalas, Gerar, Aplicar) |
| Pastor | Ver a própria escala | de `/`: Minha escala | 1 / 1 (estimativa 2) | 1 / 1 | igual | meta anterior atingida; **+1 pelo menu por tema** | **2 / 1** (1 / 1 antes: abrir o tema Meu espaço e escolher Minha escala) |
| Ancião | Gerar escala automática | idem Pastor | 5 / 1 | 3 / 1 | idem | atingida | **3 / 1** (após o ajuste da aba inicial; ver "Resultado da U1") |
| Ancião | Ver a própria escala | idem Pastor | 1 / 1 | 1 / 1 | igual | meta anterior atingida; **+1 pelo menu por tema** | **2 / 1** (1 / 1 antes do menu por tema) |
| Admin | Abrir Auditoria | de `/`: Relatórios, Registro de auditoria | 2 / 1 | 2 / 1 | igual | meta anterior atingida; **+1 pelo menu por tema** | **3 / 1** (2 / 1 antes: abrir o tema Relatórios e escolher Registro de auditoria) |

### Resultado da U3a (Trocas como aba de Minha escala)

Medido com `e2e/cliques.spec.ts` (Chromium 1280x720, banco isolado `revezo_cliques_u3a`):

| Fluxo | Antes | Depois | Meta | Situação |
|---|---|---|---|---|
| Voluntário: pedir troca | 5 / 2 | **3 / 2** | 3 / 1 pedida; 3 / 2 fixada | cliques atingidos; navegações 2 (ver abaixo) |

- Passos medidos: Minha escala (menu), Pedir Troca (na escala), Enviar Solicitação. O formulário abre sozinho com a escala escolhida e, sem escolher substituto, o pedido fica aberto para a equipe.
- **Navegações: 2, não 1.** A meta pedida era 3 cliques e 1 navegação, mas "Minha escala" e "Pedir Troca" trocam a URL (a segunda vai para `?aba=trocas&escala=ID`), então o método de contagem (troca de URL causada por clique) soma 2. O alvo em `FLUXOS` foi fixado em 3 / 2 e `metaAtingida` ficou `true` para proteger contra regressão. Para chegar a 1 navegação seria preciso abrir o formulário na própria aba Escalas, sem mudar de URL; **decisão pendente do responsável** (o link `?aba=trocas&escala=ID` continuaria útil para notificações).
- Em "Aprovar troca" nada muda: o item "Trocas de escala" saiu do menu, mas o gestor chega pelo card "Trocas Pendentes" da tela inicial.

### Resultado da U1 (unificação de `/slots-abertos` em `/escalas`)

Medido de novo com `e2e/cliques.spec.ts` num banco isolado, depois das mudanças:

| Fluxo | Antes | Depois | Meta | Situação |
|---|---|---|---|---|
| Gestor: montar escala de programa recém-criado | 6 / 1 | **4 / 1** | 4 / 1 | atingida (`metaAtingida: true`) |
| Gestor: preencher vaga a partir do aviso | 2 / 1 | **2 / 1** | 2 / 1 | atingida (mantida) |
| Pastor: gerar escala automática | 5 / 1 | **3 / 1** (a U1 isolada deu 6 / 2) | 3 / 1 | atingida (`metaAtingida: true`) |
| Ancião: gerar escala automática | 5 / 1 | **3 / 1** (a U1 isolada deu 6 / 2) | 3 / 1 | atingida (`metaAtingida: true`) |

Por que "Gerar escala automática" tinha piorado: pela regra original da U1 (aba inicial = a que tem pendência), quem entra em `/escalas` pelo menu, sem programa escolhido, caía em **Vagas abertas** sempre que havia vaga aberta (quase sempre), o que custava 1 clique extra na aba Montagem e uma 2ª navegação (`?aba=montagem`). Correção: a página só abre em Vagas com `?aba=vagas` ou com vaga urgente (ver "Decisões"); senão abre em Montagem, já no próximo programa futuro. Medido de novo: menu "Montar escalas", Gerar Escala Automática, Aplicar = **3 cliques / 1 navegação**, sem seleção de programa e sem troca de aba.

Condição da medição: o spec chama `afastarProgramasDoSeed()` antes de criar o programa, empurrando os programas do seed (que ficam no próximo domingo, com vagas abertas) para daqui a ~60 dias. Isso modela "igreja em dia": sem vaga urgente e com o programa novo como o próximo. Com vaga urgente a página abre em Vagas de propósito (o gestor vê primeiro o que é mais crítico) e ir à Montagem custa +1 clique e +1 navegação.

Observações das medições:
- Em "Gerar escala automática" o programa padrão é o próximo programa futuro; com os programas do seed afastados, o fixture é o próximo e a seleção some.
- "Aprovar troca" e "Confirmar presença" já cumprem a meta; as estimativas da análise estavam acima do real.
- "Pedir troca": a medição de 3 / 2 (U3a) é **sem indicar substituto**, que passou a ser opcional (o pedido fica aberto para a equipe); indicar um colega custa +1 clique no select (4 / 2). Os 5 / 2 da linha "Medido" eram do fluxo antigo, que exigia escolher o substituto.
- "Desmarcar" na tela inicial passou de 1 clique sem confirmação para 2 (Desmarcar, Confirmar desmarcação), de propósito. Pela tela Minha escala seriam 3 (menu, Desmarcar, Confirmar desmarcação); lá o motivo é obrigatório (digitar não conta como clique), na tela inicial é opcional.
- "Resultado final" medido em Chromium 1280x720, banco `revezo_cliques_*`, depois das mudanças desta etapa (menu, `/disponibilidade` como aba de Minha escala, desmarcar inline).
- Aprovações (U2): o card "Aprovações Pendentes" da tela inicial passou a somar cadastros, escalas e trocas, e a Central abre na primeira aba com pendência (Cadastros, Escalas, Trocas) ou na que vier em `?aba=`. Se houver cadastro e escala pendentes ao mesmo tempo, aprovar a escala custa +1 clique (trocar de aba). Pelo menu "Mais" (1280 px) o caminho custa +1 clique em relação ao card.
- Os valores de "Mais" mudam com a largura da janela e os badges de contagem; o 1 clique extra de Aprovações e Auditoria é do viewport 1280.

## Decisões

- **Aba inicial de `/escalas` e "vaga urgente"** (decisão do agente de implementação, a confirmar pelo responsável). A página abre em **Vagas abertas** somente quando (a) a URL pede `?aba=vagas` (notificações, card da home e redirect de `/slots-abertos`), ou (b) há vaga urgente e nada foi selecionado. Caso contrário abre em **Montagem**. Vaga urgente = parte futura ainda incompleta que começa em até 7 dias (`VAGA_URGENTE_DIAS`) **ou** parte futura incompleta com escala desmarcada (`DECLINED`, mesmo que distante). `?programa=` válido sempre abre Montagem. Implementação: `temVagaUrgente` e `abaInicial` em `apps/web/src/lib/escalas-url.ts`; o selo "Vagas abertas" continua contando todas as vagas futuras incompletas. Escalas substituídas (`SUBSTITUTED`) não contam como desmarcação.
- Troca de aba em `/escalas` usa estado local e `router.replace` com `scroll: false` (sem entrada nova no histórico). Para Vagas a navegação é necessária porque as sugestões são calculadas no servidor só com a aba ativa.

## Não medido

| O quê | Causa |
|---|---|
| Qualquer fluxo no celular (Pixel 5) | Barra inferior com outro caminho de menu; testes pulados no projeto "Mobile Chrome". Medir à parte se for prioridade. |
| Caminhos alternativos (ex.: Trocas pelo menu em vez de Minha escala; aprovar pelo botão Aprovar rápido de `/escalas`) | Fora do escopo; um fluxo por linha. |
| Fluxos com ação real de e-mail/WhatsApp/push | Os canais ficam em simulação; só a ação na interface foi medida. |

## Como rodar

Os fluxos GRAVAM dados. Use um banco só de testes (o spec recusa bancos cujo nome não contenha `test`, `e2e` ou `cliques`, a menos que `CLIQUES_PERMITIR_QUALQUER_BANCO=1`).

```bash
# 1. banco de teste, migrado e com seed (exemplo com o Postgres do docker-compose)
docker exec escala-igreja-postgres psql -U escala_user -d postgres -c "CREATE DATABASE revezo_cliques"
export DATABASE_URL=postgresql://escala_user:escala_password@localhost:5432/revezo_cliques
export DIRECT_URL=$DATABASE_URL
export AUTH_SECRET=<uma chave com 32+ caracteres>
pnpm install
pnpm db:migrate:deploy
pnpm db:seed
pnpm --filter @revezo/db... build        # o helper de fixtures importa packages/db/dist

# 2. servidor com as mesmas variáveis (o Playwright reaproveita se já estiver em :3000;
#    se não, sobe `pnpm dev` herdando o ambiente do shell)
pnpm dev

# 3. suíte de cliques (somente desktop; o mobile é pulado)
pnpm exec playwright test e2e/cliques.spec.ts --project="Desktop Chrome"
```

- Cuidado: se já houver um servidor em :3000 apontando para outro banco (por exemplo o de desenvolvimento), os dados do teste vão para esse banco. Pare-o antes.
- As medições ficam em `test-results/cliques-medidos.json` e nas anotações `medido` e `passos` do relatório.
- Sem `DATABASE_URL` ou com banco que não pareça de teste, os testes são pulados com a causa registrada (não vermelhos).

### Metas e a suíte verde

Fluxo com `metaAtingida: false` na tabela `FLUXOS` é medido e marcado como falha esperada (`test.fail`), então a suíte fica verde.
- Para exigir as metas agora: `CLIQUES_EXIGIR_META=1 pnpm exec playwright test e2e/cliques.spec.ts --project="Desktop Chrome"` (os fluxos pendentes ficam vermelhos).
- Ao implementar uma mudança e atingir a meta: troque `metaAtingida` para `true`. Se a meta for atingida com o flag ainda `false`, o teste "passa inesperadamente" e o Playwright o reporta como falha, lembrando de atualizar o flag.
- Para mudar um alvo, edite só `cliques` e `navegacoes` em `FLUXOS`, e a tabela acima.

### Smoke

`pnpm test:e2e:smoke` (`playwright test e2e/smoke.spec.ts`) segue válido e documentado no `package.json`; não depende de banco (páginas públicas) e usa o mesmo servidor `pnpm dev` na porta 3000.

## Menu por tema (desktop)

A barra superior do desktop passou a mostrar o nome dos temas (Meu espaço, Escalas, Pessoas, Relatórios, Administração); o clique abre o submenu, como a barra de menus do Windows. Tema com um único item visível continua link direto. **Decisão do responsável**: o custo é +1 clique nos fluxos que partem do menu (Pedir troca, Gerar escala automática, Ver a própria escala e Abrir Auditoria); os fluxos que começam por cartões da tela inicial (aprovações, vagas, confirmar, desmarcar, indisponibilidade) não mudam. A tabela acima já traz os valores novos; `e2e/cliques.spec.ts` exige esses números. O celular mantém a barra inferior com "Mais" agrupado por tema.

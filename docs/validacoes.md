# Validações e mensagens de feedback

Fonte: `apps/web/src/components/feedback/`. Testes: `apps/web/test/feedback/`.

## Problema que isto resolve

Antes, cada `*Client.tsx` tinha um único estado `message` ou `error` por tela, mostrado num `AlertBanner` no topo e
compartilhado por itens, abas e modais. Isso causava três defeitos:

- erro de modal aparecia atrás do modal, fora da vista;
- trocar de aba não limpava a mensagem;
- erro de um item aparecia no topo, longe do item.

## Princípios

1. A mensagem aparece no mesmo contexto da ação que a gerou e nunca vaza para outro contexto.
2. Erro de campo fica junto ao campo, ligado por `aria-describedby`, com `aria-invalid`.
3. Erro de ação sobre um item fica na própria linha ou cartão. Se a ação for assíncrona e falhar, oferece "Tentar de novo".
4. Erro de ação de página fica no topo da página. Se a ação foi disparada num modal, fica dentro do modal.
5. Recusa por permissão ou escopo aparece no item ou modal que tentou, não num banner global genérico.
6. Sucesso nomeia o item quando há item ("Troca de Maria aprovada"). Nas telas já migradas os textos existentes foram preservados.
7. A mensagem é limpa ao corrigir o campo, ao repetir a ação com sucesso, ao fechar o modal e ao trocar de aba.
8. Acessibilidade: erro usa `role="alert"` e `aria-live="assertive"`; os demais tipos usam `role="status"` e `aria-live="polite"` (herdado do `AlertBanner`).

## Escopos

Um escopo é uma chave de contexto. Escopos aninham com `/`.

| Escopo | Uso | Exemplo |
|---|---|---|
| `pagina` | Ação da página inteira (topo) | `scopes.page` |
| `item:<id>` | Linha, cartão ou botão específico | `scopes.item(churchId)` |
| `modal:<id>` | Ação disparada dentro de um modal | `scopes.modal('editar-voluntario')` |
| `aba:<id>` | Conteúdo preso a uma aba | `scopes.tab('timeline')` |
| `campo:<nome>` | Validação de um campo | `scopes.field('termos')` |
| `<pai>/campo:<nome>` | Campo dentro de modal, item ou aba | `scopes.field('fim', scopes.modal('x'))` |

`clearTree('modal:x')` limpa o modal e os campos dentro dele, mas não `modal:x2`.

## API

```tsx
import {
  FieldError, ScopedFeedback, scopes, useClearFeedbackOnChange, useScopedFeedback,
} from '@/components/feedback';

const fb = useScopedFeedback(); // objeto estável entre renders
```

| Método | O que faz |
|---|---|
| `fb.error / success / warning / info(scope, msg, opts?)` | Define a mensagem do escopo. `opts`: `title`, `retry`, `retryLabel` |
| `fb.set(scope, entry)` | Forma completa |
| `fb.get(scope)` / `fb.has(scope)` / `fb.entries` | Leitura |
| `fb.clear(scope)` | Limpa só aquele escopo |
| `fb.clearTree(scope)` | Limpa o escopo e os aninhados |
| `fb.clearPrefix('item:')` | Limpa um grupo |
| `fb.clearAll()` | Limpa tudo |
| `fb.clearModal(id)` | Atalho para fechar modal |
| `fb.clearField(name, parent?)` | Chamar no `onChange` do campo |
| `fb.fieldProps(name, parent?)` | `{ 'aria-invalid', 'aria-describedby' }` para espalhar no campo |
| `fb.run(scope, action, opts?)` | Executa ação assíncrona: limpa antes, mostra erro ou sucesso no escopo, `retryable` oferece "Tentar de novo" |
| `useClearFeedbackOnChange(fb, dep, scopes?)` | Limpa escopos quando `dep` muda (aba, filtro) |

Componentes:

- `<ScopedFeedback feedback={fb} scope="item:1" className="mt-2" />` renderiza o `AlertBanner` do escopo (e o botão "Tentar de novo" quando há `retry`). Não renderiza nada se o escopo está vazio.
- `<FieldError feedback={fb} name="termos" parent={scopes.modal('x')} />` renderiza `<p class="field-error" role="alert">` com o id usado em `aria-describedby`.

`AlertBanner` ganhou a prop opcional `actions` (usada para o botão de repetir).

### `fb.run` (ação assíncrona com repetição)

```tsx
const ok = await fb.run(scopes.item(swap.id), async () => {
  const res = await fetch('/api/trocas/aprovar', { method: 'POST', body });
  const json = await res.json();
  return res.ok && json.success
    ? { ok: true, message: `Troca de ${swap.requesterName} aprovada` }
    : { ok: false, error: json.error };
}, { retryable: true, fallbackError: 'Não foi possível aprovar a troca.' });
```

Em ações com resposta otimista, reverta o estado local quando `run` devolver `false`; o botão "Tentar de novo" reexecuta a mesma ação.

### Exemplo de campo

```tsx
<input {...fb.fieldProps('termos')} onChange={() => fb.clearField('termos')} />
<FieldError feedback={fb} name="termos" />
```

## Onde cada tipo de erro aparece, por tela

| Tela | Erro de campo | Erro de ação de item | Erro de ação de página ou modal | Casos corrigidos |
|---|---|---|---|---|
| login | n/a | n/a | Topo do cartão (`pagina`); limpa ao editar e-mail, senha ou código | Mensagem persistia após corrigir os dados |
| cadastro | Termos junto à caixa de seleção (`campo:termos`) | n/a | Topo (`pagina`) para erro do servidor | Erro de termos aparecia no topo, longe da caixa |
| esqueci-senha | n/a | n/a | Topo do cartão; limpa ao editar o e-mail | Mensagem persistia ao digitar outro e-mail |
| redefinir-senha | Senha curta em `campo:senha`; confirmação divergente em `campo:confirmar` | n/a | Topo (`pagina`) para erro do servidor | Erros de validação ficavam no topo, longe do campo |
| confirmar/[token] | n/a | Confirmar presença: `item:confirmar`, junto dos botões | Desmarcar: `modal:desmarcar`, dentro do formulário; limpa ao voltar | Erro de desmarcar aparecia acima dos botões, fora do formulário |
| configuracoes | n/a | n/a | Topo (`pagina`) | Sucesso e erro compartilhavam estado com outras ações |
| canais | n/a | Alternar WhatsApp e SMS: `item:<flag>`, no cartão do canal; rotina de lembretes: `item:cron`; teste: `item:teste` | n/a | Erro de um canal aparecia no topo e parecia valer para todos |
| auditoria | n/a | Exportação: `item:exportar` | Falha de consulta: `pagina` | Aviso de exportação e erro de consulta competiam pelo mesmo espaço |
| historico | n/a | Exportação: `item:exportar` | Erro por aba: `aba:participacao` e `aba:timeline` | Erro de uma aba aparecia na outra; trocar de aba não limpava |
| disponibilidade (agora aba de minha-escala) | Datas do novo período: `campo:inicio` e `campo:fim`, dentro de `item:novo-periodo` | Remover período: `item:periodo-<id>`, na linha; sucesso de remoção: `item:periodos` | Dias preferidos: `item:dias-preferidos`; novo período: `item:novo-periodo` | Validação de datas aparecia no topo; erro de remover não ficava na linha |
| igrejas | n/a | Alternar congregação: `item:<churchId>`, no cartão, com "Tentar de novo" | Criar/editar: `modal:igreja`, dentro do modal; sucesso em `pagina` | Erro de criar/editar aparecia atrás do modal |
| departamentos | n/a | Criar função: `item:funcao-<deptId>`; desvincular voluntário: `item:dept-<deptId>` com "Tentar de novo" | Novo departamento: `modal:novo-departamento`; adicionar membro: `modal:adicionar-membro`; editar membro: `modal:editar-membro` | Erros de modais e do diálogo de desvincular ficavam atrás dos diálogos |
| programas | Data de clonagem: `campo:data-clone`, dentro de `item:<programId>` | Clonar programa: `item:<programId>`, na linha, com "Tentar de novo" | Criar programa único: `modal:programa-unico`; recorrente: `modal:programa-recorrente`; limpam ao trocar a aba do modal e ao fechar | Erros do modal apareciam atrás do modal; erro de clonar ia para o topo |
| perfil | n/a | Exportar dados: `item:exportar`; 2FA (iniciar, ativar, desativar com sucesso): `item:mfa` | Salvar: `pagina`; modais de 2FA e exclusão: `modal:mfa-ativar`, `modal:mfa-desativar`, `modal:excluir-dados`; tudo é limpo ao trocar de aba | Falha ao iniciar o 2FA não aparecia em lugar nenhum; erro de uma aba permanecia em outra |
| membros | n/a | Tornar ancião (recusa por falta de congregação ou permissão): `item:<userId>`, na linha, com "Tentar de novo" | Editar voluntário (salvar, vincular e desvincular departamento): `modal:editar-voluntario`, limpo ao trocar a aba do modal; novo voluntário: `modal:novo-voluntario`; importar: `modal:importar` | Erros dos três modais apareciam atrás deles; recusa de ancião ia para o topo |
| escalas, aba Montagem (`EscalasClient.tsx`) | n/a | Atribuir voluntário: `item:slot-<slotId>`, no cartão da parte (sucesso nomeia: "Maria escalado(a) em Abertura."); remover, aprovar e copiar link: `item:assignment-<id>`, na linha do voluntário, com "Tentar de novo" (o diálogo de remoção fecha e o erro fica na linha); sucesso de remoção: `item:slot-<slotId>` | Prévia da geração automática (gerar e aplicar): `modal:previa`, dentro do modal, que continua aberto com "Tentar de novo"; sucesso de aplicar: `pagina`, no topo | Erros iam todos para um banner no topo, atrás do modal de prévia, longe da parte; trocar de programa ou de aba não limpava |
| escalas, aba Vagas abertas (`VagasAbertasClient.tsx`, antiga `/slots-abertos`) | n/a | "Escalar agora": `item:vaga-<slotId>`, no cartão da vaga, com "Tentar de novo"; sucesso no mesmo cartão ("Maria escalado(a) em Abertura.") | Sucesso de uma vaga que ficou completa e saiu da lista: `pagina`, no topo da aba | Erro de uma vaga aparecia no topo, longe dela; as duas abas compartilhavam um único estado de mensagem |
| aprovacoes | Departamento inicial do cadastro: `campo:departamento` dentro de `item:cadastro-<id>`, com `aria-invalid` | Cadastro: `item:cadastro-<id>`; escala: `item:escala-<id>`; aprovação em lote: `item:escalas-lote`; troca: `item:troca-<id>`. Resposta otimista: se falhar, o item volta à lista com o erro e "Tentar de novo" | Sucesso nomeia o item ("Cadastro de João aprovado", "Troca de Maria aprovada") em `aba:cadastros`, `aba:escalas` ou `aba:trocas`; ajuste de voluntário: `modal:ajustar-escala`, dentro do modal. Trocar de aba limpa tudo | Erros do modal de ajuste apareciam atrás dele; erro de um item ia para o topo e valia para a lista inteira; trocar de aba não limpava |
| trocas (agora aba de minha-escala, `TrocasClient.tsx`) | n/a | Responder pedido recebido: `item:recebida-<id>`; cancelar solicitação: `item:solicitada-<id>`, ambos com "Tentar de novo" e resposta otimista revertida na falha | Pedir troca: `modal:pedir-troca`, dentro do modal (que continua aberto na falha e abre já preenchido por `?escala=ID`); sucesso em `pagina`; mensagens da sub-aba em `aba:recebidas` e `aba:solicitadas`, limpas ao trocar de sub-aba. O rascunho do pedido (escala, substituto, motivo) é mantido ao fechar o modal e ao trocar de sub-aba | Erro do modal aparecia atrás dele; cancelar e responder compartilhavam um único banner no topo. A aprovação de trocas saiu desta tela (agora em `aprovacoes`) |
| minha-escala | n/a | Confirmar presença: `item:<assignmentId>`, no cartão, com "Tentar de novo" (a confirmação otimista é desfeita se falhar) | Desmarcar: `modal:desmarcar`, dentro do modal (não fecha em caso de erro); limpo ao fechar | Falha ao desmarcar/confirmar era engolida pela server action e o modal fechava como se tivesse dado certo |
| minha-escala (aba disponibilidade) | Datas do novo período: `campo:inicio` e `campo:fim` | Remover período: `item:periodo-<id>` | Dias preferidos: `item:dias-preferidos`; novo período: `item:novo-periodo` | `/disponibilidade` virou aba de `/minha-escala`; os escopos são os de `disponibilidade` (acima) |
| home (cartões de escala) | n/a | Confirmar e Desmarcar: `item:<assignmentId>`, no próprio cartão, com "Tentar de novo" | n/a | Desmarcar com 1 clique e sem aviso de erro; agora pede confirmação inline (`AssignmentCardActions`) |

### Confirmação inline (`InlineConfirm`)

Ações irreversíveis da Central de Aprovações (rejeitar cadastro, escala ou troca, cancelar pedido, aprovar escalas em lote) pedem confirmação no próprio item, sem modal: o botão vira "Confirmar ..." / "Cancelar", com motivo opcional quando a API aceita. Aprovar uma única escala ou troca não pede confirmação (como antes). O erro da ação continua indo para o escopo do item.

## Componentes compartilhados

Componentes que vivem fora de uma tela (barra de navegação, botões reutilizados) também usam `useScopedFeedback`. O escopo é do próprio componente, então o erro dele nunca aparece em outra tela nem em outro componente.

| Componente | Escopo | Onde o feedback aparece | Quando some |
|---|---|---|---|
| `ChurchSelector` (barra de navegação) | `item:congregacao` | Ao lado do seletor (`role="alert"`). 403 vira "Você não tem acesso a essa congregação." | Ao navegar (`usePathname`), ao trocar a congregação ativa e na tentativa seguinte. A barra não desmonta, por isso a limpeza explícita |
| `CalendarSubscriptionButton` | `modal:calendario` | Dentro do diálogo, com "Tentar de novo" ao gerar o link; falha ao copiar avisa para copiar manualmente (antes era engolida) | Ao fechar (botão, Escape ou clique fora), ao copiar com sucesso e ao reabrir |
| `PushNotificationManager` | `item:push` | Abaixo do cartão, via `ScopedFeedback`: erro com `role="alert"`, demais com `role="status"` | Ao iniciar nova ação (ativar/desativar). Exceções do navegador (`err.message`) não vão para a tela |
| `ConfirmDialog` / `Modal` | sem feedback próprio (não guarda mensagem; o campo de motivo é zerado a cada abertura) | n/a | Escape fecha só o diálogo do topo; com `loading` o Escape e o clique fora são ignorados |
| `InlineConfirm` | n/a | n/a | Escape cancela e devolve o foco ao botão que abriu |

### Texto de erro para a pessoa usuária

`apps/web/src/lib/api-error.ts` centraliza a tradução no cliente:

- `friendlyApiError(status, mensagemDoServidor, padrão)`: usa o texto do servidor quando é legível; descarta texto técnico ("Failed to fetch", "Unexpected token", HTML, stack) e cai na mensagem do status (401, 403, 404, 429) ou no padrão da tela.
- `apiFailure(res, data, padrão)` lança um `ApiError` já em pt-BR; no `catch`, `messageFromError(err, textoDeConexão)` mostra o texto do `ApiError` e troca qualquer outra exceção (rede, JSON inválido) pelo texto de conexão. Nunca use `err.message` direto.
- Telas já ajustadas: `confirmar/[token]`, `igrejas`, `programas`, `minha-escala/TrocasClient`, `aprovacoes` e os três componentes acima.

### Diálogos artesanais (`useDialogBehavior`)

Os modais que não usam `<Modal>` (`escalas` prévia, `membros` novo/importar/editar, `minha-escala` desmarcar, `perfil` 2FA e exclusão, `programas`, `igrejas`) usam `useDialogBehavior(aberto, fechar)` e `ref` no elemento `role="dialog"`: Escape fecha (só o diálogo do topo, também com `Modal` empilhado), foco inicial no primeiro campo, Tab preso no diálogo, foco devolvido ao fechar e `aria-describedby` apontando para o primeiro `p.meta-text`. Quando há envio em andamento (2FA, exclusão, desmarcar) o Escape é ignorado, como o botão Cancelar desabilitado. O `Modal` usa o mesmo hook, então os dois tipos se empilham corretamente.

### Abas

Abas usam `role="tab"` com `aria-selected` dentro de `ScrollTabs` (`role="tablist"`). O `ScrollTabs` aplica a ordem do Tab (só a aba selecionada) e as setas/Home/End. Perfil, edição de voluntário e criação de programa deixaram `aria-current="page"` e passaram a ser abas de verdade; `TrocasClient` ganhou `aria-controls` e `role="tabpanel"`.

### Ação repetida e resposta otimista

- `fb.run` ignora uma segunda execução no mesmo escopo enquanto a primeira não termina (inclui "Tentar de novo" e duplo clique). `AssignmentCardActions` mantém a trava de "ocupado" dentro da ação, então o retry também desabilita os botões.
- Resposta otimista reverte só o item afetado (`TrocasClient`), nunca um retrato antigo da lista. Consultas ao servidor não sobrescrevem uma ação otimista em andamento nem chegam fora de ordem.
- "Aprovar selecionadas" (`aprovacoes`) usa a interseção entre a seleção e a lista atual (filtro de departamento e itens já resolvidos).

## Como migrar uma tela pendente

1. Troque o estado `message`/`error` por `const fb = useScopedFeedback()`.
2. Para cada ação, escolha o escopo (item, modal, aba ou página) e use `fb.run` ou `fb.error/success`.
3. Renderize `<ScopedFeedback>` no lugar onde o usuário olha: na linha do item, dentro do modal, no topo da aba.
4. Feche modal com `fb.clearModal(id)`; troca de aba com `useClearFeedbackOnChange` ou `fb.clearAll()`.
5. Escreva o teste de isolamento: dispare o erro num contexto e verifique que ele não aparece nos outros (modelo em `apps/web/test/feedback/screens-admin.test.tsx`).

## Testes

- `scoped-feedback.test.tsx`: reducer, hook (isolamento, limpeza, `run`, repetição) e acessibilidade dos componentes.
- `screens-simple.test.tsx`, `screens-auth.test.tsx`, `screens-admin.test.tsx`: um ou mais testes por tela migrada.
- `screens-minha-escala.test.tsx` e `assignment-card-actions.test.tsx`: isolamento do erro entre cartões, erro de desmarcar dentro do modal, "Tentar de novo" e confirmação em dois cliques; abas de Minha escala (com os selos) e link de "Pedir Troca" com `?escala=ID`.
- `screens-trocas.test.tsx` (aba Trocas): abertura do formulário por `?escala=ID`, envio sem substituto, elegibilidade do alvo por função, rascunho preservado ao trocar de sub-aba, erro do pedido dentro do modal, reversão otimista e "Tentar de novo" ao cancelar/responder, sem vazar entre cartões.
- `minha-escala-trocas.test.ts` (servidor): aba Trocas por perfil (voluntário, gestor, ancião, pastor, admin; cada um só consulta as próprias trocas), IDOR de `?escala=ID`, dados só da aba ativa, aba inicial pela pendência, redirects de `/trocas` com a query preservada e escopo do selo.
- `screens-escalas.test.tsx`: isolamento de erro entre partes, vagas, modal da prévia e linha do voluntário em `/escalas`; limpeza ao trocar de aba; estado preservado ao ir e voltar entre as abas.
- `shared-components.test.tsx`: isolamento de escopo de `ChurchSelector` (403 traduzido, erro some ao navegar e na nova tentativa, falha de rede sem "Failed to fetch"), `CalendarSubscriptionButton` (erro no diálogo, retry, falha ao copiar, limpeza ao fechar/reabrir), `PushNotificationManager` (sem `err.message`, `role` alert/status) e `ConfirmDialog`/`Modal` (Escape, foco, `loading`, diálogos empilhados, motivo zerado, Tab preso).
- `shared-fixes.test.tsx`: `api-error`, trava de repetição em `fb.run` e `AssignmentCardActions`, `TrocasClient` (sub-aba por `initialTab`, reversão por item, setas nas abas), seleção obsoleta em `aprovacoes`, textos em pt-BR de `confirmar/[token]`, `canais` sem recarregar a página, Escape nos modais artesanais e `InlineConfirm`.
- Infraestrutura: `jsdom` e Testing Library entraram como devDependencies na raiz; arquivos `.test.tsx` usam `// @vitest-environment jsdom`.

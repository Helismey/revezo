import type { Locator, Page } from '@playwright/test';

/**
 * Contagem de cliques e navegações para os testes de `e2e/cliques.spec.ts`.
 * Metodologia completa em `docs/cliques.md`.
 *
 * O que conta como clique:
 *  - todo evento `click` com `isTrusted === true` (fase de captura). `locator.click()` do Playwright
 *    gera clique confiável; `dispatchEvent('click')` e `element.click()` via script não contam;
 *  - todo `change` de `<select>` quando o teste declarou a intenção de uma escolha do usuário com
 *    `escolherOpcao()` (o `selectOption` do Playwright dispara `change` não confiável, então a
 *    intenção é declarada explicitamente; `change` sem intenção, como reset programático, não conta).
 *
 * O que NÃO conta: digitar (`fill`/`type`), teclas, rolagem, foco, `page.goto`.
 *
 * O que conta como navegação: troca de URL (caminho + query, sem hash) do frame principal, depois de
 * `startCounting`, causada por um clique recente (até 10 s). Redirect de servidor não soma hop extra
 * (o frame só reporta a URL final), `router.refresh()` não muda a URL e reload da mesma URL é ignorado.
 * Trocas de URL sem clique anterior são listadas em `navegacoesAutomaticas` e não entram na conta.
 */

export interface ContagemCliques {
  /** Cliques confiáveis + escolhas em `<select>` declaradas. */
  cliques: number;
  /** Navegações entre telas causadas por clique. */
  navegacoes: number;
  /** Trocas de URL sem clique anterior (redirects automáticos). Não entram em `navegacoes`. */
  navegacoesAutomaticas: string[];
  /** Passo a passo legível, na ordem em que ocorreu. */
  passos: string[];
}

interface Estado {
  cliques: number;
  passos: string[];
  navegacoes: number;
  navegacoesAutomaticas: string[];
  ultimoClique: number;
  urlAtual: string;
  ativo: boolean;
  onNav: (frame: import('@playwright/test').Frame) => void;
}

const estados = new WeakMap<Page, Estado>();
const instalado = new WeakSet<Page>();

const JANELA_CAUSA_MS = 10_000;

/** Script injetado em cada documento. Mantém `window.__clicks` e avisa o Node por binding. */
function scriptDoNavegador() {
  const w = window as unknown as {
    __clicks?: { tipo: string; alvo: string; em: number }[];
    __intencaoSelect?: boolean;
    __contagemInstalada?: boolean;
    __registrarClique?: (tipo: string, alvo: string) => void;
  };
  if (w.__contagemInstalada) return;
  w.__contagemInstalada = true;
  w.__clicks = w.__clicks ?? [];

  const descrever = (el: Element | null): string => {
    if (!el) return '?';
    const alvo = (el.closest('button,a,[role="tab"],[role="menuitem"],label,select,input') ?? el) as HTMLElement;
    const texto = (alvo.getAttribute('aria-label') || alvo.textContent || '').replace(/\s+/g, ' ').trim();
    return `${alvo.tagName.toLowerCase()}${texto ? ` "${texto.slice(0, 60)}"` : ''}`;
  };

  const registrar = (tipo: string, el: Element | null) => {
    const alvo = descrever(el);
    w.__clicks!.push({ tipo, alvo, em: Date.now() });
    try {
      w.__registrarClique?.(tipo, alvo);
    } catch {
      // binding indisponível durante a troca de documento
    }
  };

  document.addEventListener(
    'click',
    (e) => {
      if (e.isTrusted) registrar('clique', e.target as Element);
    },
    true,
  );

  document.addEventListener(
    'change',
    (e) => {
      const el = e.target as Element | null;
      if (el && el.tagName === 'SELECT' && w.__intencaoSelect) {
        w.__intencaoSelect = false;
        registrar('selecao', el);
      }
    },
    true,
  );
}

/**
 * Zera a contagem e começa a registrar. Chame com a tela inicial já carregada (depois do
 * `page.goto`) e NÃO use `page.goto` depois disso.
 */
export async function startCounting(page: Page): Promise<void> {
  const anterior = estados.get(page);
  if (anterior) page.off('framenavigated', anterior.onNav);

  const estado: Estado = {
    cliques: 0,
    passos: [],
    navegacoes: 0,
    navegacoesAutomaticas: [],
    ultimoClique: 0,
    urlAtual: urlSemHash(page.url()),
    ativo: true,
    onNav: () => undefined,
  };

  estado.onNav = (frame) => {
    if (!estado.ativo || frame !== page.mainFrame()) return;
    const url = urlSemHash(frame.url());
    if (url === estado.urlAtual) return; // reload ou router.refresh: mesma URL
    const de = estado.urlAtual;
    estado.urlAtual = url;
    const causadaPorClique = Date.now() - estado.ultimoClique <= JANELA_CAUSA_MS && estado.ultimoClique > 0;
    if (causadaPorClique) {
      estado.navegacoes += 1;
      estado.passos.push(`navegação: ${caminho(de)} -> ${caminho(url)}`);
    } else {
      estado.navegacoesAutomaticas.push(`${caminho(de)} -> ${caminho(url)}`);
    }
  };
  page.on('framenavigated', estado.onNav);
  estados.set(page, estado);

  if (!instalado.has(page)) {
    instalado.add(page);
    await page.exposeBinding('__registrarClique', (_origem, tipo: string, alvo: string) => {
      const e = estados.get(page);
      if (!e || !e.ativo) return;
      e.cliques += 1;
      e.ultimoClique = Date.now();
      e.passos.push(`${tipo === 'selecao' ? 'seleção' : 'clique'}: ${alvo}`);
    });
    await page.addInitScript(scriptDoNavegador);
  }
  // Documento atual (o init script só vale para os próximos documentos).
  await page.evaluate(scriptDoNavegador);
}

/** Lê a contagem acumulada desde `startCounting`. */
export async function getCounts(page: Page): Promise<ContagemCliques> {
  const e = estados.get(page);
  if (!e) throw new Error('startCounting(page) não foi chamado.');
  // Dá tempo de eventos pendentes (binding e framenavigated) chegarem ao Node.
  await page.waitForTimeout(150);
  return {
    cliques: e.cliques,
    navegacoes: e.navegacoes,
    navegacoesAutomaticas: [...e.navegacoesAutomaticas],
    passos: [...e.passos],
  };
}

/** Para de registrar (depois de medir, para que asserts e limpeza não contem). */
export function stopCounting(page: Page): void {
  const e = estados.get(page);
  if (e) e.ativo = false;
}

/**
 * Escolha em `<select>` como um usuário faria: declara a intenção (para a contagem) e seleciona.
 * Conta como 1 clique.
 */
export async function escolherOpcao(
  page: Page,
  select: Locator,
  opcao: string | { label?: string; value?: string; index?: number },
): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __intencaoSelect?: boolean }).__intencaoSelect = true;
  });
  await select.selectOption(typeof opcao === 'string' ? { label: opcao } : opcao);
}

function urlSemHash(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

function caminho(url: string): string {
  return url || '/';
}

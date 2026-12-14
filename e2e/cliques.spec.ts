import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { escolherOpcao, getCounts, startCounting, stopCounting } from './helpers/contagem-cliques.js';
import {
  atribuir,
  bancoPermitido,
  criarCadastroPendente,
  criarPrograma,
  criarTrocaPendenteDoGestor,
  entrarComo,
  afastarProgramasDoSeed,
  limparFixtures,
  isolarFilaDeAprovacoes,
  type Conta,
} from './helpers/cliques-fixtures.js';

/**
 * Contagem de cliques e navegações por fluxo (iniciativa "reduzir cliques").
 * Metodologia, caminhos passo a passo e resultados: `docs/cliques.md`.
 *
 * COMO RODAR (exige banco de teste com seed; ver docs/cliques.md):
 *   pnpm exec playwright test e2e/cliques.spec.ts --project="Desktop Chrome"
 *
 * COMO ATUALIZAR OS ALVOS: edite só a tabela `FLUXOS` abaixo (campos `cliques` e `navegacoes`).
 *
 * COMO HABILITAR A EXIGÊNCIA DAS METAS: enquanto um fluxo tem `metaAtingida: false`, o teste mede
 * e registra o valor, mas é marcado como "falha esperada" (`test.fail`), então a suíte fica verde.
 * Duas formas de exigir a meta:
 *   1. pontual: `CLIQUES_EXIGIR_META=1 pnpm exec playwright test e2e/cliques.spec.ts` (os fluxos
 *      que ainda não chegaram ao alvo ficam vermelhos);
 *   2. definitiva: ao implementar a mudança, troque `metaAtingida` para `true` no fluxo. Se a meta
 *      for atingida com o flag ainda `false`, o teste passa inesperadamente e o Playwright o
 *      reporta como falha: é o lembrete de atualizar o flag.
 */

interface Fluxo {
  perfil: string;
  nome: string;
  /** Estimativa de cliques antes da medição (da análise de fluxos). */
  estimativaHoje: string;
  /** Teto de cliques (meta). */
  cliques: number;
  /** Teto de navegações entre telas (meta). */
  navegacoes: number;
  /** `true` quando a meta já é cumprida e deve ser exigida sempre. */
  metaAtingida: boolean;
}

export const FLUXOS = {
  gestorMontarEscala: {
    perfil: 'Gestor',
    nome: 'Montar escala de programa recém-criado',
    estimativaHoje: '~6',
    cliques: 4,
    navegacoes: 1,
    metaAtingida: true,
  },
  gestorPreencherVaga: {
    perfil: 'Gestor',
    nome: 'Preencher vaga a partir do aviso',
    estimativaHoje: '2',
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  gestorAprovarTroca: {
    perfil: 'Gestor',
    nome: 'Aprovar troca',
    estimativaHoje: '3',
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  gestorAprovarCadastro: {
    perfil: 'Gestor',
    nome: 'Aprovar cadastro',
    estimativaHoje: '4-5',
    cliques: 3,
    navegacoes: 1,
    metaAtingida: true,
  },
  gestorAprovarEscalaPreliminar: {
    perfil: 'Gestor',
    nome: 'Aprovar escala preliminar',
    estimativaHoje: '4',
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  voluntarioConfirmarPresenca: {
    perfil: 'Voluntário',
    nome: 'Confirmar presença',
    estimativaHoje: '1',
    cliques: 1,
    navegacoes: 0,
    metaAtingida: true,
  },
  voluntarioDesmarcar: {
    perfil: 'Voluntário',
    nome: 'Desmarcar escala',
    estimativaHoje: '1 (hoje; a meta de 2 inclui a confirmação adicionada)',
    cliques: 2,
    navegacoes: 0,
    metaAtingida: true,
  },
  voluntarioPedirTroca: {
    perfil: 'Voluntário',
    nome: 'Pedir troca',
    estimativaHoje: '~5',
    // menu por tema: +1 clique para abrir o tema (decisão do responsável).
    cliques: 4,
    // Minha escala e Pedir troca mudam a URL (a segunda leva a ?aba=trocas&escala=ID): 2 navegações.
    navegacoes: 2,
    metaAtingida: true,
  },
  voluntarioIndisponibilidade: {
    perfil: 'Voluntário',
    nome: 'Registrar indisponibilidade',
    estimativaHoje: '~3 (atalho da tela inicial: 2; pelo menu, Minha escala > aba: 3)',
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  pastorGerarEscala: {
    perfil: 'Pastor',
    nome: 'Gerar escala automática',
    estimativaHoje: '4',
    // menu por tema: +1 clique para abrir o tema (decisão do responsável).
    cliques: 4,
    navegacoes: 1,
    metaAtingida: true,
  },
  pastorVerPropriaEscala: {
    perfil: 'Pastor',
    nome: 'Ver a própria escala',
    estimativaHoje: '2',
    // menu por tema: +1 clique para abrir o tema (decisão do responsável).
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  anciaoGerarEscala: {
    perfil: 'Ancião',
    nome: 'Gerar escala automática',
    estimativaHoje: '4',
    // menu por tema: +1 clique para abrir o tema (decisão do responsável).
    cliques: 4,
    navegacoes: 1,
    metaAtingida: true,
  },
  anciaoVerPropriaEscala: {
    perfil: 'Ancião',
    nome: 'Ver a própria escala',
    estimativaHoje: '2',
    // menu por tema: +1 clique para abrir o tema (decisão do responsável).
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
  adminAbrirAuditoria: {
    perfil: 'Admin',
    nome: 'Abrir Auditoria',
    estimativaHoje: '2',
    // Relatórios, Registro de auditoria: o mesmo custo de antes (Mais, Auditoria).
    cliques: 2,
    navegacoes: 1,
    metaAtingida: true,
  },
} satisfies Record<string, Fluxo>;

type IdFluxo = keyof typeof FLUXOS;

const exigirMeta = process.env.CLIQUES_EXIGIR_META === '1';
const banco = bancoPermitido();
const ARQUIVO_MEDIDAS = path.resolve(process.cwd(), 'test-results', 'cliques-medidos.json');

/**
 * Navega pelo menu principal como o usuário: tema com um único item é link direto; nos demais,
 * clica no nome do tema e depois no item do submenu.
 */
async function irParaMenu(page: Page, nome: RegExp, tema: string) {
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  const link = nav.getByRole('link', { name: nome }).first();
  if (await link.isVisible()) {
    await link.click();
    return;
  }
  await nav.getByRole('button', { name: new RegExp(`^${tema}`, 'i') }).click();
  await page.getByRole('menuitem', { name: nome }).first().click();
}

function registrarMedida(id: IdFluxo, medida: Record<string, unknown>) {
  try {
    fs.mkdirSync(path.dirname(ARQUIVO_MEDIDAS), { recursive: true });
    const atual = fs.existsSync(ARQUIVO_MEDIDAS) ? JSON.parse(fs.readFileSync(ARQUIVO_MEDIDAS, 'utf8')) : {};
    atual[id] = medida;
    fs.writeFileSync(ARQUIVO_MEDIDAS, JSON.stringify(atual, null, 2));
  } catch {
    // o arquivo é só um auxílio para preencher docs/cliques.md
  }
}

/** Mede o fluxo e verifica contra a tabela. A tela inicial já deve estar carregada. */
async function medirEVerificar(page: Page, id: IdFluxo, passos: () => Promise<void>) {
  const alvo: Fluxo = FLUXOS[id];
  test.fail(!exigirMeta && !alvo.metaAtingida, 'meta ainda não atingida');

  await startCounting(page);
  await passos();
  const c = await getCounts(page);
  stopCounting(page);

  const resumo = `cliques=${c.cliques} (meta ${alvo.cliques}) navegações=${c.navegacoes} (meta ${alvo.navegacoes})`;
  test.info().annotations.push({ type: 'medido', description: resumo });
  test.info().annotations.push({ type: 'passos', description: c.passos.join(' | ') });
  console.log(`[cliques] ${alvo.perfil} / ${alvo.nome}: ${resumo}\n  ${c.passos.join('\n  ')}`);
  registrarMedida(id, {
    perfil: alvo.perfil,
    nome: alvo.nome,
    cliques: c.cliques,
    navegacoes: c.navegacoes,
    navegacoesAutomaticas: c.navegacoesAutomaticas,
    passos: c.passos,
    alvoCliques: alvo.cliques,
    alvoNavegacoes: alvo.navegacoes,
  });

  expect(c.cliques, `cliques (${c.passos.join(' > ')})`).toBeLessThanOrEqual(alvo.cliques);
  expect(c.navegacoes, 'navegações entre telas').toBeLessThanOrEqual(alvo.navegacoes);
}

async function iniciarEm(page: Page, rota: string) {
  await page.goto(rota);
  await page.waitForLoadState('networkidle');
}

test.describe('Cliques por fluxo (medição)', () => {
  test.skip(!banco.ok, `não medido: ${banco.motivo}`);
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'Desktop Chrome',
      'não medido no celular: a barra inferior tem outro caminho de menu; a medição de referência é no desktop (1280x720)',
    );
    await limparFixtures();
  });

  async function como(context: import('@playwright/test').BrowserContext, conta: Conta) {
    await entrarComo(context, conta);
  }

  test('Gestor: montar escala de programa recém-criado', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    const voluntario = await (await import('../packages/db/dist/index.js')).prisma.user.findUniqueOrThrow({
      where: { email: 'beatriz@igreja.local' },
    });
    await como(context, 'gestor');
    // O programa acabou de ser criado em /programas (a criação não entra na conta).
    await iniciarEm(page, '/programas');

    await medirEVerificar(page, 'gestorMontarEscala', async () => {
      // U1: o botão "Montar escala" do programa abre /escalas?programa=ID já no programa certo.
      await page.locator(`a[href="/escalas?programa=${programa.id}"]`).click();
      await expect(page.locator('#program-select')).toHaveValue(programa.id);
      await page.getByRole('button', { name: /escalar voluntário/i }).first().click();
      await escolherOpcao(page, page.locator('.panel-soft select').first(), { value: voluntario.id });
      await page.getByRole('button', { name: /confirmar escala/i }).click();
      await expect(page.getByText(/escalado\(a\) em/i)).toBeVisible();
    });
  });

  test('Gestor: preencher vaga a partir do aviso', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    await atribuir('voluntario', programa.slots[0].id, 'DECLINED', 'Imprevisto (fixture de cliques)');
    await como(context, 'gestor');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'gestorPreencherVaga', async () => {
      // U1: o aviso ao gestor e o cartão "Vagas Abertas" da tela inicial levam a /escalas?aba=vagas.
      await page.getByRole('link', { name: /vagas abertas/i }).first().click();
      await expect(page).toHaveURL(/\/escalas\?aba=vagas/);
      await page
        .getByRole('button', { name: /escalar agora/i })
        .first()
        .click();
      await expect(page.getByText(/escalado\(a\) em/i)).toBeVisible();
    });
  });

  test('Gestor: aprovar troca', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    const atribuicao = await atribuir('voluntario', programa.slots[0].id, 'CONFIRMED');
    await criarTrocaPendenteDoGestor(atribuicao.id);
    await como(context, 'gestor');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'gestorAprovarTroca', async () => {
      // O cartão "Trocas Pendentes" da tela inicial abre direto a aba Trocas da Central de Aprovações.
      await page.getByRole('link', { name: /trocas pendentes/i }).first().click();
      await expect(page).toHaveURL(/\/aprovacoes\?aba=trocas/);
      await page.getByRole('button', { name: /^aprovar troca$/i }).first().click();
      await expect(page.getByText(/troca de .* aprovada/i).first()).toBeVisible();
    });
  });

  test('Gestor: aprovar cadastro', async ({ page, context }) => {
    await criarCadastroPendente();
    await como(context, 'gestor');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'gestorAprovarCadastro', async () => {
      // O cartão "Aprovações Pendentes" soma as três filas; a aba inicial é a primeira com pendência (Cadastros).
      await page.getByRole('link', { name: /aprovações pendentes/i }).first().click();
      await expect(page).toHaveURL(/\/aprovacoes/);
      await page.getByRole('button', { name: /vincular & aprovar/i }).first().click();
      // Gestor de um único departamento: o departamento já vem sugerido.
      await page.getByRole('button', { name: /confirmar aprovação/i }).click();
      await expect(page.getByText(/cadastro de .* aprovado/i)).toBeVisible();
    });
  });

  test('Gestor: aprovar escala preliminar', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    await atribuir('voluntario', programa.slots[0].id, 'PENDING_APPROVAL');
    // Pré-condição do fluxo: só há escalas pendentes. Cadastro/troca residual (de rodada anterior ou de
    // outro spec no mesmo banco) faria a Central abrir noutra aba; o teste não depende mais do acaso.
    await isolarFilaDeAprovacoes();
    await como(context, 'gestor');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'gestorAprovarEscalaPreliminar', async () => {
      // Só há escalas pendentes: a Central abre direto na aba Escalas preliminares.
      await page.getByRole('link', { name: /aprovações pendentes/i }).first().click();
      await expect(page).toHaveURL(/\/aprovacoes/);
      await page.getByRole('button', { name: /^aprovar$/i }).first().click();
      await expect(page.getByText(/escala de .* aprovada/i).first()).toBeVisible();
    });
  });

  test('Voluntário: confirmar presença', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    await atribuir('voluntario', programa.slots[0].id, 'PENDING');
    await como(context, 'voluntario');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'voluntarioConfirmarPresenca', async () => {
      await page.getByRole('button', { name: /confirmar presença/i }).first().click();
      await expect(page.getByText(/presença confirmada/i).first()).toBeVisible();
    });
  });

  test('Voluntário: desmarcar escala', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    await atribuir('voluntario', programa.slots[0].id, 'PENDING');
    await como(context, 'voluntario');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'voluntarioDesmarcar', async () => {
      // 1º clique abre a confirmação no próprio cartão (sem navegar); o 2º conclui.
      await page.getByRole('button', { name: /^desmarcar$/i }).first().click();
      await expect(page.getByText('Confirmar desmarcação?')).toBeVisible();
      await page.getByRole('button', { name: /^confirmar desmarcação$/i }).click();
      await expect(page.getByRole('button', { name: /^desmarcar$/i })).toHaveCount(0, { timeout: 20_000 });
    });
  });

  test('Voluntário: pedir troca', async ({ page, context }) => {
    const programa = await criarPrograma({ partes: 1 });
    await atribuir('voluntario', programa.slots[0].id, 'CONFIRMED');
    await como(context, 'voluntario');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'voluntarioPedirTroca', async () => {
      await irParaMenu(page, /^minha escala/i, 'Meu espaço');
      // "Pedir Troca" abre a aba Trocas com o formulário já aberto e a escala escolhida (?escala=ID).
      await page.getByRole('link', { name: /pedir troca/i }).first().click();
      await expect(page.locator('#swap-assignment')).toBeVisible();
      // Sem indicar substituto: o pedido fica aberto para a equipe (indicar um colega custa +1 clique no select).
      await page.getByRole('button', { name: /enviar solicitação/i }).click();
      await expect(page.getByText('Solicitação de troca enviada com sucesso.')).toBeVisible();
    });
  });

  test('Voluntário: registrar indisponibilidade', async ({ page, context }) => {
    await como(context, 'voluntario');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'voluntarioIndisponibilidade', async () => {
      // Atalho da tela inicial leva direto à aba Disponibilidade de Minha escala (1 clique, 1 navegação).
      await page.getByRole('link', { name: /informe sua indisponibilidade/i }).click();
      await expect(page).toHaveURL(/minha-escala\?aba=disponibilidade/);
      await page.locator('#period-from').fill('2027-03-10');
      await page.locator('#period-to').fill('2027-03-12');
      await page.getByRole('button', { name: /adicionar período/i }).click();
      await expect(page.getByText(/períodos cadastrados \(1\)/i)).toBeVisible();
    });
  });

  for (const [conta, rotulo, idGerar, idVer] of [
    ['pastor', 'Pastor', 'pastorGerarEscala', 'pastorVerPropriaEscala'],
    ['anciao', 'Ancião', 'anciaoGerarEscala', 'anciaoVerPropriaEscala'],
  ] as const) {
    test(`${rotulo}: gerar escala automática`, async ({ page, context }) => {
      // Igreja em dia: sem vaga urgente (próximos 7 dias) e o programa novo é o próximo. Nessas
      // condições /escalas abre em Montagem, já no programa certo: menu, Gerar, Aplicar.
      await afastarProgramasDoSeed();
      const programa = await criarPrograma({ partes: 2 });
      await como(context, conta);
      await iniciarEm(page, '/');

      await medirEVerificar(page, idGerar, async () => {
        await irParaMenu(page, /^montar escalas/i, 'Escalas');
        await expect(page.getByRole('tab', { name: /^montagem/i })).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#program-select')).toHaveValue(programa.id);
        await page.getByRole('button', { name: /gerar escala automática/i }).click();
        await page.getByRole('button', { name: /aplicar \d+ escala/i }).click();
        await expect(page.getByText(/escala\(s\) gerada\(s\)/i).first()).toBeVisible();
      });
    });

    test(`${rotulo}: ver a própria escala`, async ({ page, context }) => {
      const programa = await criarPrograma({ partes: 1 });
      await atribuir(conta, programa.slots[0].id, 'CONFIRMED');
      await como(context, conta);
      await iniciarEm(page, '/');

      await medirEVerificar(page, idVer, async () => {
        await irParaMenu(page, /^minha escala/i, 'Meu espaço');
        await expect(page.getByRole('heading', { name: /minha escala/i })).toBeVisible();
        await expect(page.getByText(programa.title).first()).toBeVisible();
      });
    });
  }

  test('Admin: abrir Auditoria', async ({ page, context }) => {
    await como(context, 'admin');
    await iniciarEm(page, '/');

    await medirEVerificar(page, 'adminAbrirAuditoria', async () => {
      await irParaMenu(page, /^registro de auditoria/i, 'Relatórios');
      await expect(page.getByRole('heading', { name: /trilha de auditoria/i })).toBeVisible();
    });
  });
});

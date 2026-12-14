import { test, expect } from '@playwright/test';
import { injectAuthSession } from './helpers/auth';

// Regressões de layout da navegação: a barra superior não pode cobrir o logotipo em telas largas
// e nenhuma tela pode ficar mais larga que o aparelho (isso deslocava a barra inferior no celular).
test.describe('Layout da navegação', () => {
  test.beforeEach(async ({ context }) => {
    await injectAuthSession(context, { globalRole: 'ADMIN_MASTER', name: 'Admin Teste' });
  });

  test('logotipo não fica sob as abas em telas largas', async ({ page }, info) => {
    test.skip(info.project.name.includes('Mobile'), 'barra superior só existe no desktop');
    for (const width of [1280, 1536, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/escalas', { waitUntil: 'networkidle' });
      const logo = await page.locator('header a[title^="Revezo"]').boundingBox();
      const nav = page.getByRole('navigation', { name: 'Navegação principal' });
      const first = await nav.locator('a, button').first().boundingBox();
      expect(logo, `logotipo em ${width}px`).not.toBeNull();
      expect(first, `primeira aba em ${width}px`).not.toBeNull();
      expect(logo!.x + logo!.width, `logotipo cobre a primeira aba em ${width}px`).toBeLessThanOrEqual(first!.x + 1);
    }
  });

  test('liderança vê Minha escala e Aprovações na barra principal (não só em Mais) em 1280 px', async ({ page }, info) => {
    test.skip(info.project.name.includes('Mobile'), 'barra superior só existe no desktop');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/escalas', { waitUntil: 'networkidle' });
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav.getByRole('link', { name: 'Minha escala' })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Montar escalas/ })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Aprovações/ })).toBeVisible();
  });

  test('barra inferior da liderança no celular: 4 itens + Mais dentro de 360 px', async ({ page }, info) => {
    test.skip(!info.project.name.includes('Mobile'), 'verificação específica do celular');
    await page.setViewportSize({ width: 360, height: 700 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const bar = page.getByRole('navigation', { name: 'Navegação móvel principal' });
    await expect(bar.getByRole('link')).toHaveCount(4);
    await expect(bar.getByRole('button', { name: 'Mais opções de menu' })).toBeVisible();
    const nomes = await bar.getByRole('link').allInnerTexts();
    expect(nomes.map((n) => n.replace(/\d+/g, '').replace(/\s+/g, ' ').trim())).toEqual([
      'Início',
      'Montar escalas',
      'Aprovações',
      'Minha escala',
    ]);
    for (const alvo of [...(await bar.getByRole('link').all()), bar.getByRole('button', { name: 'Mais opções de menu' })]) {
      const box = await alvo.boundingBox();
      expect(box, 'item da barra inferior').not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
  });

  test('/disponibilidade redireciona para a aba de Minha escala preservando a query', async ({ page }) => {
    await page.goto('/disponibilidade?origem=perfil');
    // Com loading.tsx o redirect chega por streaming: espera a URL final.
    await page.waitForURL(/\/minha-escala/);
    const url = new URL(page.url());
    expect(url.pathname).toBe('/minha-escala');
    expect(url.searchParams.get('aba')).toBe('disponibilidade');
    expect(url.searchParams.get('origem')).toBe('perfil');
  });

  test('/trocas redireciona para a aba Trocas de Minha escala preservando a query (inclusive ?escala=ID)', async ({ page }) => {
    await page.goto('/trocas?escala=id-qualquer&origem=push');
    await page.waitForURL(/\/minha-escala/);
    const url = new URL(page.url());
    expect(url.pathname).toBe('/minha-escala');
    expect(url.searchParams.get('aba')).toBe('trocas');
    expect(url.searchParams.get('escala')).toBe('id-qualquer');
    expect(url.searchParams.get('origem')).toBe('push');
    // ID que não é de uma escala do usuário é ignorado: o formulário não abre
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('/trocas?aba=aprovacoes continua indo para a Central de Aprovações', async ({ page }) => {
    await page.goto('/trocas?aba=aprovacoes');
    await page.waitForURL(/\/aprovacoes/);
    expect(new URL(page.url()).searchParams.get('aba')).toBe('trocas');
  });

  test('nenhuma tela fica mais larga que o aparelho', async ({ page }, info) => {
    test.skip(!info.project.name.includes('Mobile'), 'verificação específica do celular');
    // 16 telas x 2 larguras; com `next dev` cada rota compila na primeira visita e estoura os 30 s padrão
    test.setTimeout(180_000);
    const telas = [
      '/', '/minha-escala', '/escalas', '/minha-escala?aba=trocas', '/minha-escala?aba=disponibilidade', '/perfil', '/membros', '/departamentos',
      '/programas', '/escalas?aba=vagas', '/aprovacoes', '/historico', '/canais', '/configuracoes', '/igrejas', '/auditoria',
    ];
    for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 700 });
    for (const path of telas) {
      await page.goto(path, { waitUntil: 'networkidle' });
      // Seletor com opção muito longa (ex.: nome de programa + data): não pode alargar a página
      await page.evaluate(() => {
        const select = document.createElement('select');
        select.className = 'input w-auto';
        select.innerHTML = '<option>Culto de Celebração - Bairro Novo — 13 de dezembro de 2026 às 19:00</option>';
        document.body.prepend(select);
      });
      // Referência é a largura do aparelho: no celular o innerWidth cresce junto com o conteúdo largo
      const deviceWidth = page.viewportSize()!.width;
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, `${path} com rolagem horizontal em ${width}px`).toBeLessThanOrEqual(deviceWidth);
      const bar = await page.locator('nav.fixed').boundingBox();
      expect(bar?.width ?? 0, `barra inferior em ${path} (${width}px)`).toBeLessThanOrEqual(deviceWidth);
    }
    }
  });
});

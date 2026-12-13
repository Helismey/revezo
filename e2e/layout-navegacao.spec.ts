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

  test('nenhuma tela fica mais larga que o aparelho', async ({ page }, info) => {
    test.skip(!info.project.name.includes('Mobile'), 'verificação específica do celular');
    // 16 telas x 2 larguras; com `next dev` cada rota compila na primeira visita e estoura os 30 s padrão
    test.setTimeout(180_000);
    const telas = [
      '/', '/minha-escala', '/escalas', '/trocas', '/disponibilidade', '/perfil', '/membros', '/departamentos',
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

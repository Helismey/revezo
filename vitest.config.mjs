import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './apps/web/src'),
    },
  },
  test: {
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL ||
        'postgresql://postgres@127.0.0.1:5432/escala_test?schema=public',
      DIRECT_URL:
        process.env.DIRECT_URL ||
        'postgresql://postgres@127.0.0.1:5432/escala_test?schema=public',
      AUTH_SECRET: 'teste-nao-usar-em-producao-000000000000000000',
      CRON_SECRET: 'teste-cron',
      NOTIFICATIONS_DRIVER: 'fake',
    },
    // Os dois arquivos de integração truncam e recriam dados no MESMO banco (resetDatabase). Rodando em
    // paralelo na suíte completa, um apagava os dados do outro (26 falhas espúrias). Ficam num projeto
    // próprio, com arquivos em série; o restante da suíte segue em paralelo.
    projects: [
      {
        extends: true,
        test: {
          name: 'db-integracao',
          include: [
            'packages/db/test/integration-db.test.ts',
            'packages/db/test/assignment-integrity.test.ts',
          ],
          exclude: ['**/node_modules/**', '**/dist/**'],
          fileParallelism: false,
          // TRUNCATE/transações reais disputam CPU e conexões com o resto da suíte; 10 s de hook
          // estourava sob carga (HookTimeoutError em resetDatabase). Só este projeto ganha folga.
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'unitarios',
          include: ['packages/**/test/**/*.test.ts', 'apps/**/test/**/*.test.{ts,tsx}'],
          exclude: [
            '**/node_modules/**',
            '**/dist/**',
            'e2e/**',
            'packages/db/test/integration-db.test.ts',
            'packages/db/test/assignment-integrity.test.ts',
          ],
        },
      },
    ],
  },
});

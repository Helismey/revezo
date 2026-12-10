import { defineConfig } from 'prisma/config';

// O Prisma 7 não carrega .env sozinho; no CI e em produção as variáveis já vêm do ambiente.
try {
  process.loadEnvFile();
} catch {
  // sem .env local: usa as variáveis do ambiente
}

// `prisma generate` não abre conexão, mas o Prisma 7 exige uma URL no config. Sem variável
// definida (lint, build e CI sem banco) usa um endereço inválido: qualquer comando que de
// fato conecte (migrate, db push) falha com erro de conexão em vez de atingir outro banco.
const NO_DATABASE_URL = 'postgresql://invalid:invalid@invalid.invalid:5432/invalid';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // CLI (migrate, db push): URL direta, sem pool. Cai para DATABASE_URL se DIRECT_URL não existir.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? NO_DATABASE_URL,
  },
});

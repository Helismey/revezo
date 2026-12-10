import { createHmac } from 'crypto';
import type { BrowserContext } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const SESSION_COOKIE_NAME = 'revezo_sess';

function getSessionSecret(): string {
  if (process.env.AUTH_SECRET) {
    return process.env.AUTH_SECRET.replace(/^["']|["']$/g, '');
  }

  for (const envPath of ['apps/web/.env', '.env', 'packages/db/.env']) {
    const fullPath = path.resolve(process.cwd(), envPath);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      const match = content.match(/^AUTH_SECRET=["']?([^"'\r\n]+)["']?/m);
      if (match && match[1]) {
        return match[1];
      }
    }
  }

  return 'chave-secreta-padrao-desenvolvimento-revezo-32b';
}

const SESSION_SECRET = getSessionSecret();

export interface MockSessionOptions {
  userId?: string;
  name?: string;
  email?: string;
  globalRole?: 'ADMIN_MASTER' | 'USER';
  status?: 'ACTIVE' | 'PENDING' | 'BLOCKED';
}

/**
 * Cria o payload e assinatura HMAC idênticos aos gerados pelo auth-service.ts da aplicação.
 */
export function generateMockSessionToken(options: MockSessionOptions = {}): string {
  const payload = {
    userId: options.userId || 'usr_test_123',
    globalRole: options.globalRole || 'USER',
    status: options.status || 'ACTIVE',
    name: options.name || 'Voluntário de Teste',
    email: options.email || 'voluntario@revezo.local',
    createdAt: Date.now(),
  };

  const json = JSON.stringify(payload);
  const base64Data = Buffer.from(json, 'utf8').toString('base64url');
  const signature = createHmac('sha256', SESSION_SECRET)
    .update(base64Data)
    .digest('base64url');

  return `${base64Data}.${signature}`;
}

/**
 * Injeta o cookie de sessão autenticada diretamente no contexto do Playwright.
 */
export async function injectAuthSession(
  context: BrowserContext,
  options: MockSessionOptions = {},
  domain = 'localhost'
) {
  await ensureE2eUser(options);
  const token = generateMockSessionToken(options);
  await context.addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: token,
      domain,
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/**
 * Garante que o usuário da sessão fictícia exista no banco de teste.
 * Desde que `getCurrentUserContext` falha fechado (usuário inexistente => sem contexto),
 * uma sessão assinada para um usuário que não está no banco é tratada como não autenticada.
 */
async function ensureE2eUser(options: MockSessionOptions) {
  if (!process.env.DATABASE_URL) return;
  const { prisma } = await import('../../packages/db/dist/index.js');
  const id = options.userId || 'usr_test_123';
  // E-mail único por usuário (o campo é @unique) e papel válido no enum do banco.
  const email = options.email || `${id}@revezo.local`;
  const role = options.globalRole === 'ADMIN_MASTER' ? 'ADMIN_MASTER' : 'USER';
  await prisma.user.upsert({
    where: { id },
    update: {
      name: options.name || 'Voluntário de Teste',
      globalRole: role,
      status: options.status || 'ACTIVE',
    },
    create: {
      id,
      name: options.name || 'Voluntário de Teste',
      email,
      passwordHash: 'e2e-sem-login',
      globalRole: role,
      status: options.status || 'ACTIVE',
    },
  });
}

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const FORBIDDEN_AUDIT_ACTIONS = new Set([
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
]);

const auditModelCache = new WeakMap<object, any>();

function createProtectedAuditModel(modelDelegate: any) {
  if (modelDelegate && typeof modelDelegate === 'object') {
    const cached = auditModelCache.get(modelDelegate);
    if (cached) return cached;
  }

  const proxy = new Proxy(modelDelegate, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && FORBIDDEN_AUDIT_ACTIONS.has(prop)) {
        return async () => {
          throw new Error(
            `AuditLog é somente-inserção (Regra 19). A ação '${prop}' é estritamente proibida.`
          );
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  if (modelDelegate && typeof modelDelegate === 'object') {
    auditModelCache.set(modelDelegate, proxy);
  }

  return proxy;
}

function wrapClientWithAuditGuard<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === 'auditLog') {
        const delegate = Reflect.get(target, prop, receiver);
        return createProtectedAuditModel(delegate);
      }
      if (prop === '$transaction') {
        const origTx = Reflect.get(target, prop, receiver) as Function;
        return async function (arg: any, ...rest: any[]) {
          if (typeof arg === 'function') {
            return origTx.call(
              target,
              async (txClient: any) => arg(wrapClientWithAuditGuard(txClient)),
              ...rest
            );
          }
          return origTx.call(target, arg, ...rest);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

/**
 * `connection_limit` é um parâmetro da URL do Prisma (ex.: `?pgbouncer=true&connection_limit=1`
 * na Vercel com pooler). O driver `pg` não o entende, então vira o tamanho máximo do pool;
 * sem ele, usa o padrão do `pg`.
 */
export function readConnectionLimit(url: string | undefined): number | undefined {
  if (!url) return undefined;
  try {
    const value = Number(new URL(url).searchParams.get('connection_limit'));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

function createPrismaClient(): PrismaClient {
  // Prisma 7: o driver é um adaptador explícito. DATABASE_URL é a URL com pool do app.
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: readConnectionLimit(process.env.DATABASE_URL),
  });
  const baseClient = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  return wrapClientWithAuditGuard(baseClient) as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

// Mantém o singleton em globalThis inclusive em lambdas serverless aquecidas (prevenindo exaustão de pool de conexões)
globalForPrisma.prisma = prisma;

import { NextResponse, type NextRequest } from 'next/server';
import { buildContentSecurityPolicy, generateNonce } from '@/lib/csp';

const PUBLIC_PATHS = [
  '/login',
  '/cadastro',
  '/esqueci-senha',
  '/redefinir-senha',
  '/offline',
  '/manifest.json',
  '/favicon.ico',
  '/sw.js',
  '/icon-192.png',
  '/icon-512.png',
];

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Marcador de curta duração gravado quando o proxy manda um usuário "já logado" de /login para /.
// Se ele voltar a /login com o marcador ativo, a página protegida rejeitou a sessão (assinatura
// inválida, usuário removido ou revogado): o cookie é obsoleto e o ciclo / <-> /login precisa parar.
const LOGIN_BOUNCE_COOKIE = 'revezo_login_bounce';
const LOGIN_BOUNCE_TTL_SECONDS = 10;

// Tamanho máximo da query preservada no `from` do redirect ao login.
const MAX_FROM_SEARCH_LENGTH = 512;

/**
 * Validação de origem para mitigar CSRF em requisições de mutação de API (Regra 12).
 */
function isAllowedOrigin(origin: string, host: string): boolean {
  try {
    const originUrl = new URL(origin);
    // 1. Mesma origem (Host bate com o cabeçalho Host da requisição)
    if (originUrl.host === host) return true;

    // 2. Clientes nativos móveis (Capacitor / Localhost dev)
    if (
      origin === 'capacitor://localhost' ||
      origin === 'http://localhost' ||
      originUrl.hostname === 'localhost' ||
      originUrl.hostname === '127.0.0.1'
    ) {
      return true;
    }

    // 3. Domínio da aplicação explicitamente configurado
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (appUrl) {
      const parsedAppUrl = new URL(appUrl);
      if (originUrl.host === parsedAppUrl.host) return true;
    }

    return false;
  } catch {
    return false;
  }
}

const SESSION_MAX_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * Verifica se o payload do cookie revezo_sess corresponde a uma sessão ativa e não expirada.
 * Impede loop infinito de redirecionamento entre /login e / quando o cookie está expirado ou inválido.
 */
function isCookiePayloadActiveAndFresh(cookieValue: string): boolean {
  try {
    const [base64Data, signature] = cookieValue.split('.');
    if (!base64Data || !signature) return false;

    const base64Standard = base64Data.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64Standard);
    const payload = JSON.parse(json) as {
      status?: string;
      createdAt?: number;
      lastActiveAt?: number;
    };

    if (payload.status !== 'ACTIVE') return false;
    if (typeof payload.createdAt !== 'number') return false;

    const now = Date.now();
    if (now - payload.createdAt > SESSION_MAX_LIFETIME_MS) return false;

    const lastActive = typeof payload.lastActiveAt === 'number' ? payload.lastActiveAt : payload.createdAt;
    if (now - lastActive > SESSION_IDLE_TIMEOUT_MS) return false;

    return true;
  } catch {
    return false;
  }
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get('host') || '';
  const origin = request.headers.get('origin');

  // 1. Tratamento seguro de CORS Preflight (OPTIONS) em rotas de API
  if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
    const allowed = origin && isAllowedOrigin(origin, host) ? origin : `https://${host}`;
    return new NextResponse(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': allowed,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  // 2. Proteção CSRF / Origin em chamadas mutantes para rotas de API
  // Webhooks (/api/webhooks) usam HMAC criptográfico e cron (/api/cron) usa Bearer token
  const isWebhookOrCron = pathname.startsWith('/api/webhooks') || pathname.startsWith('/api/cron');
  if (pathname.startsWith('/api/') && MUTATING_METHODS.has(request.method) && !isWebhookOrCron) {
    const referer = request.headers.get('referer');
    const customHeader = request.headers.get('x-requested-with');
    const sourceToVerify = origin || referer;

    if (!sourceToVerify && !customHeader) {
      return NextResponse.json(
        { success: false, error: 'Origem não autorizada (proteção CSRF/CORS).' },
        { status: 403 }
      );
    }

    if (sourceToVerify && !isAllowedOrigin(sourceToVerify, host)) {
      return NextResponse.json(
        { success: false, error: 'Origem não autorizada (proteção CSRF/CORS).' },
        { status: 403 }
      );
    }
  }

  const isPublic =
    PUBLIC_PATHS.some((path) => pathname === path) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/public') ||
    pathname.startsWith('/confirmar') ||
    pathname.startsWith('/api/confirmar') ||
    pathname.startsWith('/api/cron') ||
    pathname.startsWith('/api/calendario') ||
    pathname.startsWith('/api/webhooks') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.ico') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.js');

  const sessionCookie = request.cookies.get('revezo_sess');

  // 3. Controle de acesso por rota protegida
  if (!isPublic && !sessionCookie) {
    const loginUrl = new URL('/login', request.url);
    // Preserva o deep link inteiro (caminho + query) para voltar a ele depois do login. Query
    // enorme é descartada (evita URL gigante); o destino é revalidado em login/page.tsx.
    const search = request.nextUrl.search;
    loginUrl.searchParams.set('from', search.length <= MAX_FROM_SEARCH_LENGTH ? pathname + search : pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 4. Redirecionamento se já logado com sessão ativa e dentro do prazo (evita loop com cookie expirado)
  let shouldClearStaleSession = false;
  if (sessionCookie && (pathname === '/login' || pathname === '/cadastro')) {
    const bounced = request.cookies.has(LOGIN_BOUNCE_COOKIE);
    if (!bounced && isCookiePayloadActiveAndFresh(sessionCookie.value)) {
      const redirect = NextResponse.redirect(new URL('/', request.url));
      redirect.cookies.set(LOGIN_BOUNCE_COOKIE, '1', {
        maxAge: LOGIN_BOUNCE_TTL_SECONDS,
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
      });
      return redirect;
    }
    shouldClearStaleSession = true;
  }

  // CSP com nonce por requisição (SEC-12): o Next lê o nonce do cabeçalho CSP da requisição.
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    isProduction: process.env.NODE_ENV === 'production',
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);

  if (shouldClearStaleSession) {
    response.cookies.delete('revezo_sess');
    response.cookies.delete(LOGIN_BOUNCE_COOKIE);
  }

  // 5. Injeta cabeçalhos defensivos essenciais em todas as respostas (Regra 12)
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (origin && isAllowedOrigin(origin, host)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

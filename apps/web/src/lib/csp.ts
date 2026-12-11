/**
 * Content-Security-Policy com nonce por requisição (Regra 12, OWASP A05, SEC-12).
 * Usado pelo proxy.ts: o Next lê o nonce do cabeçalho CSP da requisição e o aplica
 * automaticamente aos scripts do framework (exige renderização dinâmica, que o layout raiz já tem).
 * Roda no runtime do proxy (Web Crypto), sem dependências de Node.
 */

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function buildContentSecurityPolicy(options: {
  nonce: string;
  isProduction: boolean;
}): string {
  const { nonce, isProduction } = options;

  const scriptSrc = [
    "script-src 'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    // Em desenvolvimento o React usa eval para depuração; proibido em produção.
    ...(isProduction ? [] : ["'unsafe-eval'"]),
  ].join(' ');

  return [
    "default-src 'self'",
    scriptSrc,
    // Atributos style="" do React e estilos do Next exigem 'unsafe-inline'; scripts não.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProduction ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { buildContentSecurityPolicy, generateNonce } from '../src/lib/csp';
import { proxy } from '../src/proxy';

function directive(csp: string, name: string): string {
  return csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
}

describe('CSP com nonce (SEC-12)', () => {
  it('produção: script-src usa nonce + strict-dynamic, sem unsafe-inline nem unsafe-eval', () => {
    const csp = buildContentSecurityPolicy({ nonce: 'abc123', isProduction: true });
    const script = directive(csp, 'script-src');
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('desenvolvimento: permite unsafe-eval (React debug) e não força HTTPS', () => {
    const csp = buildContentSecurityPolicy({ nonce: 'abc123', isProduction: false });
    expect(directive(csp, 'script-src')).toContain("'unsafe-eval'");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('generateNonce gera valores base64 distintos a cada chamada', () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toEqual(b);
    expect(a).toMatch(/^[A-Za-z0-9+/=]{16,}$/);
  });

  it('proxy: cada requisição recebe CSP própria e repassa o nonce via x-nonce', () => {
    const r1 = proxy(new NextRequest('http://localhost/login'));
    const r2 = proxy(new NextRequest('http://localhost/login'));
    const csp1 = r1.headers.get('Content-Security-Policy') ?? '';
    const csp2 = r2.headers.get('Content-Security-Policy') ?? '';
    const n1 = /'nonce-([^']+)'/.exec(csp1)?.[1];
    const n2 = /'nonce-([^']+)'/.exec(csp2)?.[1];
    expect(n1).toBeTruthy();
    expect(n2).toBeTruthy();
    expect(n1).not.toEqual(n2);
    // O Next lê o nonce do header de requisição sobrescrito (x-middleware-request-*).
    expect(r1.headers.get('x-middleware-request-x-nonce')).toBe(n1);
    expect(r1.headers.get('x-middleware-request-content-security-policy')).toBe(csp1);
  });
});

import type { NextConfig } from 'next';

// A Content-Security-Policy NÃO é definida aqui: ela precisa de nonce por requisição e é
// gerada em src/proxy.ts via src/lib/csp.ts (SEC-12). Uma CSP estática com 'unsafe-inline'
// aqui seria aplicada em conjunto e anularia o ganho do nonce.

const securityHeaders = [
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  {
    key: 'X-DNS-Prefetch-Control',
    value: 'off',
  },
  {
    key: 'X-Permitted-Cross-Domain-Policies',
    value: 'none',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@revezo/contracts', '@revezo/domain', '@revezo/db'],
  experimental: {
    optimizePackageImports: [
      '@phosphor-icons/react',
      '@revezo/contracts',
      '@revezo/domain',
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;

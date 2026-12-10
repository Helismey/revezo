# Roadmap

## Fase 1 — Base
Autenticação, perfis, autocadastro com aprovação, cadastro completo, departamentos e funções, programas com clonagem, escala manual com bloqueio de conflito e limite de 2 por dia, tema da igreja.
Segurança da fase: senhas com scrypt (ADR-009), sessão segura, rate limit, MFA admin, `can()` com matriz de testes, cabeçalhos, `AuditLog`, CI com varredura de segredos e auditoria de dependências.
Critério de pronto: gestor monta uma escala completa, o sistema impede conflito e terceira escala no dia, e o checklist de `docs/security/checklist-pre-release.md` passa.

## Fase 2 — Comunicação
Segurança da fase: tokens de uso único, opt-out, webhooks assinados, logs sem dados pessoais.
Disponibilidade e preferências, confirmação por link, lembretes 7/2/1 dia (e-mail e push primeiro, WhatsApp em seguida), painel de slots abertos.

## Fase 3 — Inteligência
Substituição automática, pedidos de troca, alerta de sobrecarga, histórico de participação.

## Fase 3.5 — Mobile
PWA completo (offline e push) e, se houver demanda, Capacitor (skills pwa-offline-push e migracao-mobile-capacitor; regras 09 e 17).

## Fase 4 — Automação e relatórios
Geração automática de escala por programa, relatórios, refinamentos de desempenho e dívida técnica.

## Trilha de manutenção — majors de dependências (planejado em 2026-12-10)
Cada major é um PR próprio, mesclado só com a `main` verde. Versões de referência no registro do npm: web-push 4.0.0, Next 16.5.1, Tailwind 4.3.5, Prisma 7.10.1, TypeScript 6.0.3 e 7.0.2. Node 24 (CI e local) atende todos os requisitos.

| # | Major | Risco | Esforço | Por que nesta posição |
|---|---|---|---|---|
| 1 | web-push 3.6.7 → 4.0.0 | Baixo | Pequeno | Usado só em `push-channel.ts`; a API de `setVapidDetails` e `sendNotification` na documentação é igual à da 3.x |
| 2 | Next 15.5 → 16 | Médio | Médio | Muda o empacotador (Turbopack por padrão); fazer antes do Tailwind e do Prisma evita migrar sobre base que ainda vai mudar |
| 3 | Tailwind 3.4 → 4 | Médio-alto | Médio | Risco visual, não de lógica; independe do Prisma |
| 4 | Prisma 6 → 7 | Alto | Grande | Toca a camada de dados; só depois do deploy do lote de segurança e da re-cifragem em produção |
| 5 | TypeScript 5.9 → 6.0.3 → 7 | Alto | Pequeno a médio | Depende de as ferramentas suportarem o compilador novo; por último |

### Passos por etapa
1. **web-push 4** (concluído, #127): subir a versão e revisar `@types/web-push` (3.6.4; a 4.0.0 não declara tipos próprios); ler o changelog oficial antes do PR (não estava na documentação indexada); validar com testes, pois o envio real exige um serviço de push.
2. **Next 16** (concluído: `middleware.ts` virou `proxy.ts`, Turbopack padrão, 16.5.1; aviso conhecido do `export *` de `@prisma/client` some com o Prisma 7): codemod `middleware-to-proxy` (`middleware.ts` vira `proxy.ts`); remover flags `--turbopack`; conferir que o proxy roda em Node; fallback `next build --webpack`. Sem uso síncrono de `cookies()`/`headers()` e sem plugin de webpack no `next.config.ts`. Validar com `next build`, e2e e o `sw.js` do PWA.
3. **Tailwind 4** (concluído: `@tailwindcss/postcss`, tokens em `@theme static` no `globals.css`, `tailwind.config.ts` removido; 31 de 36 capturas idênticas às do v3, `.btn-sm` ganhou `leading-5` para manter a altura de linha): `npx @tailwindcss/upgrade` em branch própria; `tailwind.config.ts` (66 linhas) vai para `@theme`; PostCSS passa a `@tailwindcss/postcss`; revisar à mão o `globals.css` (208 linhas, 40 usos de `@apply`/`@layer`/`@tailwind`, incluindo `.btn`, `.card` e `.tab`). Conferir no guia oficial o suporte de navegadores (pesa para celulares antigos). Validar com capturas antes e depois das mesmas 19 telas.
4. **Prisma 7**: `@prisma/adapter-pg` e `prisma.config.ts` (o `directUrl` some: a URL direta vira o `url` do config e o app usa a URL com pool no adaptador); gerador `prisma-client` com `output` obrigatório; atualizar os 7 imports de `@prisma/client` e o `export *` em `packages/db/src/index.ts`; mover o seed para o config; `migrate dev` deixa de gerar o client e de rodar o seed; reaplicar e testar a guarda de `AuditLog` somente-inserção em `client.ts` (o `$use` foi removido). Validar com testes de integração no banco real, `migrate deploy` em banco novo e `reencrypt:fields` em simulação.
5. **TypeScript**: 6.0.3 concluído (sem nenhum ajuste de código; fixado em `~6.0.3`, pois o `latest` do npm já é o 7.0.2); depois 7, só se `next build` e `tsx` passarem num teste rápido, porque a API programática do compilador novo ainda "não está pronta" e o Next a usa para checar tipos. O repo não usa `baseUrl` nem `moduleResolution` removidos.

### Validação em todo PR
Install congelado, build dos pacotes, lint, typecheck, `next build`, vitest, e2e (desktop e celular) e `pnpm audit`.

### Condições
- Prisma 7 não começa antes do deploy do ADR-023 (com `FIELD_ENCRYPTION_KEY` definida) e da re-cifragem em produção; misturar migração de ORM com migração de dados criptografados dificulta achar a causa de uma falha.
- Tailwind 4 pode correr em paralelo ao Prisma 7, em worktree separada, mas a mesclagem é uma de cada vez.
- A migração nativa do Capacitor (JDK 17+ e dispositivo) é uma trilha à parte; estes majors só afetam a web.
- O Dependabot vai reabrir PRs dos majors; ignorá-los exige editar `.github/dependabot.yml`, arquivo protegido, só por pedido direto do responsável.

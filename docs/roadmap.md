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

## Trilha de manutenção — majors de dependências (concluída em 2026-12-10)

Log: web-push 4.0.0 (#127), Next 16.5 (`middleware.ts` virou `proxy.ts`, Turbopack padrão), Tailwind 4.3 (`@theme` no `globals.css`, `tailwind.config.ts` removido), Prisma 7.10 (adaptador `@prisma/adapter-pg`, `prisma.config.ts`, fixado em `~7.10.1` porque o `latest` do npm já apontava para candidato a release do 8) e TypeScript 6.0.3 (#130) seguido de 7.0.2 (fixado em `~7.0.2`), cada um em PR próprio com a `main` verde. Detalhes técnicos de cada migração ficam no histórico dos PRs e em `docs/deploy-vercel.md` (pool de conexões do Prisma 7).

**Prisma 7 e re-cifragem em produção (pendência real).** A condição antiga "Prisma 7 não começa antes da re-cifragem em produção" ficou superada: o ORM foi migrado primeiro e a `main` ficou verde com a suíte completa. A migração de dados criptografados é agora uma tarefa independente e **ainda pendente em produção**: executar `reencrypt:fields` com `FIELD_ENCRYPTION_KEY` definida (ADR-023, `docs/security/field-encryption-key.md`), confirmar que não restam registros legados e só então remover o fallback de leitura com `AUTH_SECRET`. Registrado em `docs/tech-debt.md`.

Fora desta trilha: a migração nativa do Capacitor (JDK 17+ e dispositivo) só entra com demanda por app nativo, e ignorar PRs de major do Dependabot exige editar `.github/dependabot.yml`, arquivo protegido, só por pedido direto do responsável.

import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import './globals.css';
import { prisma } from '@revezo/db';
import { getApprovalCounts } from '@/lib/approvals';
import { getSession, getCurrentUserContext, clearSession, getActiveChurchContext } from '@/lib/auth-service';
import { getAuthorizedMenuItems, getMobileNavigation, MenuBadgeCounts } from '@revezo/domain';
import { Navbar } from '@/components/Navbar';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { PwaRegister } from '@/components/PwaRegister';
import { CapacitorInit } from '@/components/CapacitorInit';
import { InstallPwaBanner } from '@/components/InstallPwaBanner';
import { ShieldCheck } from '@/components/Icons';
import { redirect } from 'next/navigation';
import { countReceivedSwaps } from '@/lib/trocas-recebidas';

export const metadata: Metadata = {
  title: 'Revezo',
  description: 'Sistema web de escalas de departamentos para igrejas',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Escala',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/logo-icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icon-192.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0F4C5C',
};

async function logoutAction() {
  'use server';
  await clearSession();
  redirect('/login');
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // 1. Contexto de congregação ativa, sessão e contexto de autorização em paralelo
  const [churchContext, session, userContext] = await Promise.all([
    getActiveChurchContext(),
    getSession(),
    getCurrentUserContext(),
  ]);
  const currentChurch = churchContext.church;
  const churchName = currentChurch?.name || 'Revezo';
  const primaryColor = currentChurch?.primaryColor || '#0F4C5C';
  const secondaryColor = currentChurch?.secondaryColor || '#F59E0B';

  const authorizedItems = userContext ? getAuthorizedMenuItems(userContext) : [];
  const { bottomBar, moreSheet } = userContext ? getMobileNavigation(userContext) : { bottomBar: [], moreSheet: [] };

  // 3. Contadores de Badges
  const badgeCounts: MenuBadgeCounts = {
    pendingApprovals: 0,
    openSlots: 0,
    unconfirmed: 0,
  };

  if (session && userContext) {
    try {
      const isManagerOrAdmin =
        userContext.globalRole === 'ADMIN_MASTER' ||
        userContext.globalRole === 'PASTOR' ||
        userContext.globalRole === 'ELDER' ||
        userContext.departmentMemberships.some((m) => m.role === 'MANAGER');

      const managedDeptIds =
        userContext.globalRole === 'ADMIN_MASTER' || userContext.globalRole === 'PASTOR' || userContext.globalRole === 'ELDER'
          ? undefined
          : userContext.departmentMemberships
              .filter((m) => m.role === 'MANAGER')
              .map((m) => m.departmentId);

      const myDeptIds = userContext.departmentMemberships.map((m) => m.departmentId);

      const [pendingApprovals, futureSlots, unconfirmed, receivedSwaps] = await Promise.all([
        // Cadastros + escalas preliminares + trocas, cada fila no escopo do perfil
        isManagerOrAdmin
          ? getApprovalCounts(userContext, currentChurch?.id).then((c) => c.total)
          : Promise.resolve(0),
        isManagerOrAdmin
          ? prisma.programSlot.findMany({
              where: {
                startsAt: { gte: new Date() },
                ...(managedDeptIds ? { departmentId: { in: managedDeptIds } } : {}),
                ...(currentChurch?.id ? { program: { churchId: currentChurch.id } } : {}),
              },
              select: {
                requiredCount: true,
                _count: {
                  select: {
                    assignments: {
                      where: { status: { in: ['PENDING', 'CONFIRMED'] } },
                    },
                  },
                },
              },
            })
          : Promise.resolve([]),
        prisma.assignment.count({
          where: {
            userId: session.userId,
            status: 'PENDING',
          },
        }),
        // Trocas recebidas aguardando resposta: somam ao selo de "Minha escala" (aba Trocas)
        countReceivedSwaps(session.userId, myDeptIds),
      ]);

      badgeCounts.pendingApprovals = pendingApprovals;
      badgeCounts.openSlots = futureSlots.filter(
        (s) => s._count.assignments < s.requiredCount
      ).length;
      badgeCounts.unconfirmed = unconfirmed + receivedSwaps;
    } catch {
      // Ignora erro de consulta em caso de falha de conexão inicial
    }
  }

  return (
    <html
      lang="pt-BR"
      style={
        {
          '--color-primary': primaryColor,
          '--color-secondary': secondaryColor,
        } as React.CSSProperties
      }
    >
      <body className="flex min-h-screen flex-col bg-bg font-body text-ink antialiased">
        {session && (
          <Navbar
            churchName={churchName}
            currentChurch={currentChurch}
            availableChurches={churchContext.availableChurches}
            canSwitchChurch={churchContext.canSwitchChurch}
            userName={session.name}
            userRole={
              userContext?.departmentMemberships.some((m) => m.role === 'MANAGER')
                ? 'MANAGER'
                : userContext?.globalRole || session.globalRole
            }
            items={authorizedItems}
            badgeCounts={badgeCounts}
            onLogout={logoutAction}
          />
        )}

        <div className="flex flex-1 flex-col">
          <main className={`flex-1 ${session ? 'pb-24 md:pb-8' : ''}`}>
            <div className="mx-auto w-full max-w-page px-4 py-6 sm:px-6 md:py-8 lg:px-8">
              <PwaRegister />
              <CapacitorInit />
              <InstallPwaBanner />
              {session && session.globalRole === 'ADMIN_MASTER' && !session.mfaEnabled && (
                <div role="note" className="card mb-6 overflow-hidden">
                  <div className="flex items-center gap-3 bg-danger-soft px-4 py-3">
                    <ShieldCheck size={24} weight="fill" className="shrink-0 text-danger" aria-hidden="true" />
                    <h4 className="text-sm font-semibold text-danger-ink">Ação de Segurança Obrigatória</h4>
                  </div>
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="meta-text">
                      Como Administrador Geral, a ativação da autenticação em duas etapas (2FA) é mandatória para a proteção do sistema.
                    </p>
                    <a href="/perfil" className="btn btn-primary btn-sm shrink-0 whitespace-nowrap">
                      Ativar 2FA no Perfil →
                    </a>
                  </div>
                </div>
              )}
              {children}
            </div>
          </main>
        </div>

        {session && bottomBar.length > 0 && (
          <MobileBottomNav
            primaryItems={bottomBar}
            moreItems={moreSheet}
            badgeCounts={badgeCounts}
            onLogout={logoutAction}
          />
        )}
      </body>
    </html>
  );
}

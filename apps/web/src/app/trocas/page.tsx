import { redirect } from 'next/navigation';
import { buildMinhaEscalaUrl } from '../minha-escala/abas';

/**
 * `/trocas` virou a aba Trocas de `/minha-escala`. Este redirect de servidor mantém vivos os links
 * antigos (notificações já enviadas, favoritos) e deve ficar permanente. A query é preservada,
 * inclusive `?escala=ID`; quem decide se o ID vale é a página de destino.
 *
 * - `?aba=aprovacoes` (link antigo de gestor) vai para a Central de Aprovações.
 * - `?aba=solicitadas` abre a sub-aba "Minhas Solicitações" (`?sub=solicitadas`).
 */
export default async function TrocasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { aba, ...resto } = await searchParams;
  const abaPedida = Array.isArray(aba) ? aba[0] : aba;

  if (abaPedida === 'aprovacoes') {
    redirect('/aprovacoes?aba=trocas');
  }

  if (abaPedida === 'solicitadas') {
    redirect(buildMinhaEscalaUrl('trocas', { ...resto, sub: 'solicitadas' }));
  }

  redirect(buildMinhaEscalaUrl('trocas', resto));
}

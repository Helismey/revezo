import { redirect } from 'next/navigation';
import { buildEscalasVagasRedirect, type QueryRecord } from '@/lib/escalas-url';

/**
 * U1: o painel de vagas abertas virou a aba "Vagas abertas" de /escalas. Esta rota fica só como
 * redirect de servidor para os links antigos (notificações já enviadas, favoritos).
 * Guard de sessão, permissão e escopo de dados vivem em /escalas.
 */
export default async function SlotsAbertosPage({
  searchParams,
}: {
  searchParams?: Promise<QueryRecord>;
}) {
  const query = searchParams ? await searchParams : {};
  redirect(buildEscalasVagasRedirect(query));
}

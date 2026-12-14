import { redirect } from 'next/navigation';
import { buildMinhaEscalaUrl } from '../minha-escala/abas';

/**
 * /disponibilidade virou a aba "Disponibilidade" de /minha-escala. A rota antiga continua valendo
 * (links salvos, notificações já enviadas) e preserva a query. O guard de sessão está no destino.
 */
export default async function DisponibilidadePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(buildMinhaEscalaUrl('disponibilidade', await searchParams));
}

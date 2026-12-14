import { prisma } from '@revezo/db';

export const MSG_FUNCOES_FORA_DO_DEPARTAMENTO = 'Uma ou mais funções não pertencem ao departamento selecionado';

/**
 * Confere que todas as funções informadas existem e pertencem ao departamento (mesmo critério da
 * aprovação de cadastro). Lista vazia é válida. Evita aceitar IDs de funções de outro departamento
 * ou de outra congregação (a camada de banco apenas ignoraria os inválidos, sem avisar).
 */
export async function functionsBelongToDepartment(
  departmentId: string,
  functionIds: readonly string[] | null | undefined
): Promise<boolean> {
  const ids = Array.from(new Set(functionIds ?? []));
  if (ids.length === 0) return true;
  const found = await prisma.departmentFunction.findMany({
    where: { id: { in: ids }, departmentId },
    select: { id: true },
  });
  return found.length === ids.length;
}

/**
 * Mensagens de erro de API para a pessoa usuária (pt-BR). Nada de texto técnico na tela:
 * "Failed to fetch", "Unexpected token <", stack ou HTML de erro viram frases em português.
 */

export const NETWORK_ERROR_MESSAGE = 'Erro de conexão. Verifique sua internet e tente de novo.';

const TECHNICAL =
  /failed to fetch|networkerror|network request|load failed|unexpected (token|end)|is not valid json|typeerror|syntaxerror|referenceerror|\bundefined\b|\bnull\b|econn|etimedout|abort|internal server error|bad gateway|service unavailable|gateway timeout|status code|^\s*</i;

/** Verdadeiro para texto de exceção do navegador/servidor que não deve aparecer na tela. */
export function isTechnicalMessage(message: unknown): boolean {
  if (typeof message !== 'string') return true;
  const text = message.trim();
  if (!text) return true;
  return TECHNICAL.test(text);
}

/** Texto padrão por status HTTP (403 e 404 não podem aparecer como erro genérico). */
export function statusMessage(status: number | undefined, fallback: string): string {
  if (status === 401) return 'Sua sessão expirou. Entre novamente para continuar.';
  if (status === 403) return 'Você não tem permissão para fazer isso.';
  if (status === 404) return 'Não encontramos este item. Atualize a página e tente de novo.';
  if (status === 429) return 'Muitas tentativas seguidas. Aguarde um instante e tente de novo.';
  return fallback;
}

/**
 * Escolhe a mensagem: a do servidor quando é texto legível; senão a do status (403/404...);
 * senão o `fallback` da tela.
 */
export function friendlyApiError(
  status: number | undefined,
  serverMessage: unknown,
  fallback: string,
): string {
  if (typeof serverMessage === 'string' && !isTechnicalMessage(serverMessage)) return serverMessage.trim();
  return statusMessage(status, fallback);
}

/** Erro com texto já pronto para a tela (pt-BR). Só ele é exibido como veio. */
export class ApiError extends Error {
  readonly status: number | undefined;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Monta o `ApiError` de uma resposta com falha: texto do servidor (se legível), 403/404 ou o padrão da tela. */
export function apiFailure(
  res: { status: number },
  data: { error?: unknown } | null | undefined,
  fallback: string,
): ApiError {
  return new ApiError(friendlyApiError(res.status, data?.error, fallback), res.status);
}

/** Para `catch`: `ApiError` mostra o próprio texto; qualquer outra exceção (rede, JSON) vira `networkFallback`. */
export function messageFromError(err: unknown, networkFallback: string = NETWORK_ERROR_MESSAGE): string {
  return err instanceof ApiError ? err.message : networkFallback;
}

export const E2E_MOCK_TOKEN = 'e2e-token-valido-teste';

/**
 * O token de confirmação fictício usado nos testes E2E só vale quando o
 * ambiente o habilita de forma explícita (ALLOW_E2E_MOCK_TOKENS=true) e
 * nunca em produção, mesmo que a variável esteja definida por engano.
 */
export function isE2eMockTokenAllowed(token: string): boolean {
  return (
    token === E2E_MOCK_TOKEN &&
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_E2E_MOCK_TOKENS === 'true'
  );
}

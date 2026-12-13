import { vi } from 'vitest';

export interface FakeRoute {
  /** Trecho da URL (string) ou expressão regular. */
  url: string | RegExp;
  method?: string;
  /** Resposta JSON. Pode ser função para variar por chamada. */
  json: unknown | ((body: unknown, call: number) => unknown);
  status?: number;
  /** Faz o fetch rejeitar (falha de rede). */
  networkError?: boolean;
}

/**
 * Substitui `fetch` por rotas falsas. A primeira rota que casar com URL e método vence.
 * Rotas sem correspondência respondem 404 com `{ success: false, error: 'rota não simulada' }`.
 */
export function stubFetch(routes: FakeRoute[]) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const counters = new Map<FakeRoute, number>();
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    let body: unknown = undefined;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    calls.push({ url, method, body });
    const route = routes.find(
      (r) =>
        (typeof r.url === 'string' ? url.includes(r.url) : r.url.test(url)) &&
        (!r.method || r.method.toUpperCase() === method),
    );
    if (!route) {
      return { ok: false, status: 404, json: async () => ({ success: false, error: 'rota não simulada' }) };
    }
    if (route.networkError) throw new TypeError('Failed to fetch');
    const n = (counters.get(route) ?? 0) + 1;
    counters.set(route, n);
    const payload = typeof route.json === 'function' ? (route.json as (b: unknown, c: number) => unknown)(body, n) : route.json;
    const status = route.status ?? 200;
    return { ok: status < 400, status, json: async () => payload, blob: async () => new Blob(['{}']) };
  });
  vi.stubGlobal('fetch', fn);
  return { fn, calls };
}

export const fail = (error: string, status = 400) => ({ status, json: { success: false, error } });

/** APIs de navegador ausentes no jsdom e usadas pelos componentes (ResizeObserver, scrollIntoView). */
export function stubBrowserApis() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
}

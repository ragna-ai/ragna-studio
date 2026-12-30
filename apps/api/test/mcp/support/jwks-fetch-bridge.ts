// No server listens in tests, so answer the JWKS fetch with `app.request()`.
import { app } from '../../../src/app';

let realFetch: typeof fetch | undefined;

function toRequestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function installMcpJwksFetchBridge(): void {
  if (realFetch) return;
  realFetch = globalThis.fetch;

  globalThis.fetch = (async (input, init) => {
    const url = toRequestUrl(input);
    if (url.includes('/auth/jwks')) {
      return app.request(url, init);
    }
    return realFetch!(input, init);
  }) as typeof fetch;
}

export function uninstallMcpJwksFetchBridge(): void {
  if (!realFetch) return;
  globalThis.fetch = realFetch;
  realFetch = undefined;
}

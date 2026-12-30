import { describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../src/app';
import { allowedOrigins } from '../../src/utils/allowed-origins';

// Catches a controller missing `.use(authMiddleware)`. The `/workspace/*` guard masks some removals, so sabotage-test with `notificationController`.

interface RouteUnderTest {
  method: string;
  path: string;
}

function collectRoutesRequiringAuth(): RouteUnderTest[] {
  const seen = new Set<string>();
  const routes: RouteUnderTest[] = [];

  for (const { method, path } of app.routes) {
    if (
      method === 'ALL' ||
      path === '/health' ||
      path.startsWith('/auth/') ||
      path.startsWith('/.well-known/')
    ) {
      continue;
    }

    const key = `${method} ${path}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    routes.push({ method, path });
  }

  return routes;
}

function toRequestPath(path: string): string {
  return path.replace(/:[^/]+/g, 'placeholder');
}

describe('every route requires authentication unless explicitly public', () => {
  const routes = collectRoutesRequiringAuth();

  // Guards against passing vacuously.
  test('found a non-trivial number of routes to sweep', () => {
    expect(routes.length).toBeGreaterThan(30);
  });

  test.each(routes)(
    '$method $path rejects a request with no session cookie',
    async ({ method, path }) => {
      const response = await app.request(toRequestPath(path), {
        method,
        // A real Origin passes requireAllowedOrigin, isolating the auth check.
        headers: { origin: allowedOrigins[0] ?? '' },
      });

      expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
    },
  );
});

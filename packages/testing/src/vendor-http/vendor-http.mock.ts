// A vendor request no route matches throws, so it never reaches the real API.
import { GOOGLE_DRIVE_ROUTES } from '../cloud-drive/vendors/google-drive.routes';
import { GMAIL_MAILBOX_ROUTES, gmailDrafts } from '../mail/vendors/gmail.routes';
import { GRAPH_MAILBOX_ROUTES, graphDrafts } from '../mail/vendors/graph.routes';
import { LINKEDIN_ROUTES } from '../social/vendors/linkedin.routes';
import {
  VENDOR_HOSTS,
  vendorJson,
  type VendorEndpoint,
  type VendorHost,
  type VendorHttpMethod,
  type VendorRequest,
  type VendorRoute,
} from './vendor-route';

const BASE_ROUTES: readonly VendorRoute[] = GMAIL_MAILBOX_ROUTES.concat(
  GRAPH_MAILBOX_ROUTES,
  GOOGLE_DRIVE_ROUTES,
  LINKEDIN_ROUTES,
);

const HTTP_METHODS: readonly VendorHttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

interface VendorOverride {
  route: VendorRoute;
  remaining: number;
}

export interface VendorHttpState {
  requests: VendorRequest[];
  overrides: VendorOverride[];
  /** In milliseconds. */
  sleeps: number[];
}

export const vendorHttp: VendorHttpState = { requests: [], overrides: [], sleeps: [] };

export function resetVendorHttpMock(): void {
  vendorHttp.requests = [];
  vendorHttp.overrides = [];
  vendorHttp.sleeps = [];
  gmailDrafts.clear();
  graphDrafts.clear();
}

/** Records the delay and resolves at once. */
export function recordVendorSleep(ms: number): Promise<void> {
  vendorHttp.sleeps.push(ms);
  return Promise.resolve();
}

export interface VendorOverrideOptions {
  /** Then the base route takes over. */
  times?: number;
}

/** The newest override wins. */
export function overrideVendorRoute(route: VendorRoute, options: VendorOverrideOptions = {}): void {
  vendorHttp.overrides.unshift({ route, remaining: options.times ?? Number.POSITIVE_INFINITY });
}

export interface VendorFailure {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  times?: number;
}

export function failVendorEndpoint(endpoint: VendorEndpoint, failure: VendorFailure): void {
  overrideVendorRoute(
    {
      method: endpoint.method,
      host: endpoint.host,
      path: endpoint.path,
      respond: () =>
        vendorJson(failure.body ?? { error: { code: 'fakeFailure' } }, {
          status: failure.status,
          headers: failure.headers,
        }),
    },
    { times: failure.times },
  );
}

export function vendorRequestsTo(endpoint: VendorEndpoint): VendorRequest[] {
  return vendorHttp.requests.filter(
    (request) =>
      request.method === endpoint.method &&
      request.url.hostname === endpoint.host &&
      endpoint.path.test(request.url.pathname),
  );
}

export function isVendorHost(url: URL): boolean {
  return VENDOR_HOSTS.some((host: VendorHost) => host === url.hostname);
}

function readMethod(init: RequestInit | undefined): VendorHttpMethod {
  const method = (init?.method ?? 'GET').toUpperCase();
  const known = HTTP_METHODS.find((candidate) => candidate === method);
  if (!known) {
    throw new Error(`Vendor HTTP fake: unsupported method ${method}`);
  }
  return known;
}

function readBody(body: RequestInit['body']): string | null {
  if (body === undefined || body === null) return null;
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString('utf-8');
  return String(body);
}

export function toVendorRequest(url: URL, init: RequestInit | undefined): VendorRequest {
  return {
    method: readMethod(init),
    url,
    headers: new Headers(init?.headers),
    body: readBody(init?.body),
    bytes: init?.body instanceof Uint8Array ? init.body : null,
  };
}

function matchRoute(route: VendorRoute, request: VendorRequest): RegExpMatchArray | null {
  if (route.method !== request.method || route.host !== request.url.hostname) return null;
  return request.url.pathname.match(route.path);
}

export async function answerVendorOverride(request: VendorRequest): Promise<Response | null> {
  for (const override of vendorHttp.overrides) {
    if (override.remaining <= 0) continue;
    const match = matchRoute(override.route, request);
    if (!match) continue;

    override.remaining -= 1;
    vendorHttp.requests.push(request);
    return override.route.respond(request, match);
  }
  return null;
}

export async function answerVendorBaseRoute(request: VendorRequest): Promise<Response> {
  vendorHttp.requests.push(request);

  for (const route of BASE_ROUTES) {
    const match = matchRoute(route, request);
    if (match) return route.respond(request, match);
  }

  throw new Error(
    `Vendor HTTP fake: no route for ${request.method} ${request.url.toString()}. Add a base route or a test override.`,
  );
}

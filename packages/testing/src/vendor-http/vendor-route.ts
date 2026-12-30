export const VENDOR_HOSTS = [
  'api.linkedin.com',
  'gmail.googleapis.com',
  'graph.microsoft.com',
  'www.googleapis.com',
  'www.linkedin.com',
] as const;

export type VendorHost = (typeof VENDOR_HOSTS)[number];

export type VendorHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface VendorRequest {
  method: VendorHttpMethod;
  url: URL;
  headers: Headers;
  body: string | null;
  /** For binary uploads `body` can't hold. */
  bytes: Uint8Array | null;
}

export type VendorResponder = (
  request: VendorRequest,
  match: RegExpMatchArray,
) => Response | Promise<Response>;

/** `path` matches the pathname, query excluded. */
export interface VendorRoute {
  method: VendorHttpMethod;
  host: VendorHost;
  path: RegExp;
  respond: VendorResponder;
}

/** Lets a test override an endpoint with a failure. */
export type VendorEndpoint = Pick<VendorRoute, 'method' | 'host' | 'path'>;

export interface VendorJsonOptions {
  status?: number;
  headers?: Record<string, string>;
}

export function vendorJson(body: unknown, options: VendorJsonOptions = {}): Response {
  const headers = new Headers(options.headers);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { status: options.status ?? 200, headers });
}

export function vendorEmpty(status = 204, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

export function vendorRoute(endpoint: VendorEndpoint, respond: VendorResponder): VendorRoute {
  return { method: endpoint.method, host: endpoint.host, path: endpoint.path, respond };
}

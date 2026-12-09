/**
 * Client helper for BFF calls (`/api/*`). Success bodies are `{ data, attribution? }`, errors are
 * `{ error: { code, message, details? } }` (apps/web/API.md, "Conventions"). Every failure becomes
 * a `BffError` so components can branch on `code`; aborts are rethrown untouched so TanStack Query
 * treats them as cancellations, not failures.
 */

/** Error codes the BFF sends, from the table in API.md. */
export const SERVER_ERROR_CODES = [
  'BAD_REQUEST',
  'NOT_FOUND',
  'TRADE_BLOCKED',
  'COMMAND_STALE',
  'ORDER_NOT_BUILDABLE',
  'GEO_BLOCKED',
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'CONFIG_ERROR',
  'INTERNAL_ERROR',
] as const;

export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];

/**
 * Codes raised in the browser: the request never got an answer (`NETWORK_ERROR`), the answer was
 * not the BFF's JSON shape (`INVALID_RESPONSE`), or an error status carried no known code
 * (`UNKNOWN_ERROR`).
 */
export type ClientErrorCode = 'NETWORK_ERROR' | 'INVALID_RESPONSE' | 'UNKNOWN_ERROR';

export type BffErrorCode = ServerErrorCode | ClientErrorCode;

export class BffError extends Error {
  override readonly name = 'BffError';

  constructor(
    /** HTTP status, or 0 when no response arrived. */
    readonly status: number,
    readonly code: BffErrorCode,
    message: string,
    readonly details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export function isBffError(error: unknown, code?: BffErrorCode): error is BffError {
  return error instanceof BffError && (code === undefined || error.code === code);
}

export interface BffEnvelope<T> {
  data: T;
  /** "Powered by CoinGecko API" on responses that carry `/onchain/*` data (AGENTS.md inv. 6). */
  attribution?: string;
}

export interface FetchJsonInit extends Omit<RequestInit, 'body'> {
  /** Serialized as the JSON request body. */
  json?: unknown;
  /** Injected for tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
}

/** Calls a BFF route and returns the whole success envelope (`data` plus `attribution`). */
export async function fetchJsonEnvelope<T>(
  path: string,
  init: FetchJsonInit = {},
): Promise<BffEnvelope<T>> {
  // Client code talks only to our BFF (FRONTEND.md §6); an absolute URL here is a bug.
  if (!path.startsWith('/api/')) {
    throw new TypeError(`fetchJson only calls BFF routes under /api/, got "${path}"`);
  }

  const { json, fetch: fetchImpl = globalThis.fetch, headers, ...rest } = init;
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Accept', 'application/json');
  if (json !== undefined) requestHeaders.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetchImpl(path, {
      ...rest,
      headers: requestHeaders,
      body: json === undefined ? undefined : JSON.stringify(json),
    });
  } catch (error) {
    if (isAbortError(error, init.signal)) throw error;
    throw new BffError(0, 'NETWORK_ERROR', 'Network request failed', undefined, { cause: error });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbortError(error, init.signal)) throw error;
    if (response.ok) {
      throw new BffError(response.status, 'INVALID_RESPONSE', 'Response is not JSON', undefined, {
        cause: error,
      });
    }
    // An error page from a proxy or the platform (HTML 502, plain-text 451, ...).
    throw new BffError(response.status, codeForStatus(response.status), statusMessage(response));
  }

  if (!response.ok) throw toBffError(response, body);

  if (!isRecord(body) || !('data' in body)) {
    throw new BffError(response.status, 'INVALID_RESPONSE', 'Response has no data field');
  }
  return typeof body.attribution === 'string'
    ? { data: body.data as T, attribution: body.attribution }
    : { data: body.data as T };
}

/** Calls a BFF route and returns its `data`. */
export async function fetchJson<T>(path: string, init?: FetchJsonInit): Promise<T> {
  return (await fetchJsonEnvelope<T>(path, init)).data;
}

function toBffError(response: Response, body: unknown): BffError {
  const error = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  const code =
    typeof error?.code === 'string' && isServerErrorCode(error.code)
      ? error.code
      : codeForStatus(response.status);
  const message =
    typeof error?.message === 'string' && error.message !== ''
      ? error.message
      : statusMessage(response);
  return new BffError(response.status, code, message, error?.details);
}

function isServerErrorCode(code: string): code is ServerErrorCode {
  return (SERVER_ERROR_CODES as readonly string[]).includes(code);
}

/** Best guess when the body has no known code, mirroring the status table in API.md. */
function codeForStatus(status: number): BffErrorCode {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 404:
      return 'NOT_FOUND';
    case 429:
      return 'RATE_LIMITED';
    case 451:
      return 'GEO_BLOCKED';
    case 500:
      return 'INTERNAL_ERROR';
    default:
      return status > 500 ? 'UPSTREAM_ERROR' : 'UNKNOWN_ERROR';
  }
}

function statusMessage(response: Response): string {
  return response.statusText !== ''
    ? `${response.status} ${response.statusText}`
    : `Request failed with status ${response.status}`;
}

function isAbortError(error: unknown, signal: AbortSignal | null | undefined): boolean {
  // Browsers reject with a DOMException named AbortError, which is an Error subclass.
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

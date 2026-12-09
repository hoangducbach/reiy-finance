import { createActionHeaders } from '@solana/actions';
import type { ActionError } from '@solana/actions';
import { toErrorResponse } from '@/server/http';
import type { ApiErrorBody } from '@/server/http';

/**
 * Solana Actions spec version announced in `X-Action-Version` (spec §5.1). The installed
 * `@solana/actions-spec` types go up to v2.4, but blink clients refuse servers that announce a
 * version above the one they support, so we stay on 2.2.1. Our responses use v2.2 features (the
 * extra `type: 'transaction'` on linked actions is ignored by v2.2 clients) plus one v2.3 feature:
 * the `external-link` POST response for gasless orders, which a v2.2 client could not complete in
 * the wallet anyway.
 */
export const ACTION_VERSION = '2.2.1';

/** CORS and Actions headers required on every Actions response, including errors and OPTIONS. */
export const ACTIONS_HEADERS: Readonly<Record<string, string>> = Object.freeze(
  createActionHeaders({ chainId: 'mainnet', actionVersion: ACTION_VERSION }),
);

/** Actions responses carry live on-chain safety state or unsigned transactions. */
const NO_STORE = 'no-store';

function actionHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(ACTIONS_HEADERS);
  headers.set('cache-control', NO_STORE);
  if (extra) {
    new Headers(extra).forEach((value, key) => headers.set(key, value));
  }
  return headers;
}

/** JSON body with the Actions headers. */
export function actionJsonResponse<T>(
  body: T,
  init: { status?: number; headers?: HeadersInit } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: actionHeaders(init.headers),
  });
}

/** Actions error shape `{ message }` (never the BFF `{ error }` body). */
export function actionErrorResponse(status: number, message: string): Response {
  const body: ActionError = { message };
  return actionJsonResponse(body, { status });
}

/** `204` preflight answer for every Actions route. */
export function actionOptionsResponse(): Response {
  return new Response(null, { status: 204, headers: actionHeaders() });
}

/**
 * Maps any thrown value to an Actions error. Reuses the BFF mapping of `toErrorResponse` (same
 * statuses, same generic 5xx messages, same server-side logging) and only changes the body shape
 * and headers, so the two never disagree on how an error is classified.
 */
export async function toActionErrorResponse(error: unknown): Promise<Response> {
  const response = toErrorResponse(error);
  let message = 'Internal server error';
  try {
    const body = (await response.json()) as ApiErrorBody;
    message = body.error.message;
  } catch {
    // Keep the generic message.
  }
  return actionErrorResponse(response.status, message);
}

/** Wraps an Actions route handler so every thrown error becomes an Actions error response. */
export function withActionErrorHandling<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      return toActionErrorResponse(error);
    }
  };
}

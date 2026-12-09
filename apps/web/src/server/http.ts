import { ConfigError } from '@reiy/config';
import { CoinGeckoInputError } from '@reiy/coingecko';
import { IssuerPairConstraintError, UpstreamError } from '@reiy/core';
import { JupiterValidationError } from '@reiy/jupiter';
import { InvalidSymbolError, SymbolNotFoundError } from '@reiy/reference-price';
import {
  InvalidMintAddressError,
  MintAccountNotFoundError,
  NotAMintAccountError,
} from '@reiy/solana';
import { ZodError } from 'zod';

/** Stable error codes returned in `{ error: { code, message } }` bodies. */
export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'TRADE_BLOCKED'
  | 'COMMAND_STALE'
  | 'ORDER_NOT_BUILDABLE'
  | 'GEO_BLOCKED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'CONFIG_ERROR'
  | 'INTERNAL_ERROR';

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}

/** An error a handler throws on purpose; mapped to its status and code as is. */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function jsonResponse<T>(data: T, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  options: { details?: unknown; headers?: HeadersInit } = {},
): Response {
  const body: ApiErrorBody = {
    error: { code, message, ...(options.details !== undefined && { details: options.details }) },
  };
  return jsonResponse(body, { status, headers: options.headers });
}

const BAD_REQUEST_ERRORS = [
  CoinGeckoInputError,
  JupiterValidationError,
  InvalidMintAddressError,
  NotAMintAccountError,
  InvalidSymbolError,
  IssuerPairConstraintError,
] as const;

const NOT_FOUND_ERRORS = [MintAccountNotFoundError, SymbolNotFoundError] as const;

/**
 * Maps any thrown value to a JSON error response. Messages of 5xx errors stay generic: upstream
 * and config details are logged on the server, never sent to clients.
 */
export function toErrorResponse(error: unknown, headers?: HeadersInit): Response {
  if (error instanceof ApiError) {
    return errorResponse(error.status, error.code, error.message, {
      details: error.details,
      headers,
    });
  }
  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return errorResponse(400, 'BAD_REQUEST', 'Invalid request', { details, headers });
  }
  if (BAD_REQUEST_ERRORS.some((type) => error instanceof type)) {
    return errorResponse(400, 'BAD_REQUEST', (error as Error).message, { headers });
  }
  if (NOT_FOUND_ERRORS.some((type) => error instanceof type)) {
    return errorResponse(404, 'NOT_FOUND', (error as Error).message, { headers });
  }
  if (error instanceof UpstreamError) {
    console.error(`[bff] upstream error from ${error.service}: ${error.message}`);
    if (error.status === 404) {
      return errorResponse(404, 'NOT_FOUND', `${error.service} has no such resource`, { headers });
    }
    if (error.status === 429) {
      return errorResponse(429, 'RATE_LIMITED', `${error.service} rate limit reached`, { headers });
    }
    return errorResponse(502, 'UPSTREAM_ERROR', `${error.service} request failed`, { headers });
  }
  if (error instanceof ConfigError) {
    console.error(`[bff] ${error.message}`);
    return errorResponse(500, 'CONFIG_ERROR', 'Server is not configured', { headers });
  }
  console.error('[bff] unhandled error', error);
  return errorResponse(500, 'INTERNAL_ERROR', 'Internal server error', { headers });
}

/** Wraps a route handler so every thrown error becomes a JSON error response. */
export function withErrorHandling<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

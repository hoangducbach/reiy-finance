import { UpstreamError } from '@reiy/core';
import { describeExecuteCode, orderErrorReason } from './codes.js';
import type {
  JupiterClient,
  JupiterClientOptions,
  JupiterExecuteParams,
  JupiterExecuteResult,
  JupiterOrder,
  JupiterOrderError,
  JupiterOrderParams,
  JupiterPlatformFee,
  JupiterReferralConfig,
} from './types.js';
import {
  JupiterValidationError,
  validateExecuteParams,
  validateOrderParams,
  validateReferral,
} from './validation.js';

export const JUPITER_SWAP_V2_BASE_URL = 'https://api.jup.ag/swap/v2';
export const JUPITER_SERVICE = 'jupiter';

const MAX_UPSTREAM_MESSAGE_LENGTH = 200;

type JsonObject = Record<string, unknown>;

/**
 * Wraps an HTTP or network failure of the Jupiter API. Still an {@link UpstreamError}; carries the
 * Jupiter `code` and `signature` when the error body had them (an `/execute` 500 may include a
 * signature, so the transaction can still be looked up on chain).
 */
export class JupiterHttpError extends UpstreamError {
  constructor(
    status: number | null,
    message: string,
    readonly code: number | null = null,
    readonly signature: string | null = null,
    options?: { cause?: unknown },
  ) {
    super(JUPITER_SERVICE, status, message, options);
  }
}

/**
 * `GET /order` answered HTTP 400: no router or market maker quoted the pair (for example "No market
 * maker quoted this Ondo swap" outside Ondo's hours). Params are validated before the call, so a
 * 400 means no quote, not a bad request from Reiy.
 */
export class JupiterNoQuoteError extends JupiterHttpError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(400, message, null, null, options);
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new JupiterValidationError('baseUrl', 'must be an absolute URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new JupiterValidationError('baseUrl', 'must use http or https');
  }
  return url.toString().replace(/\/+$/, '');
}

/** Builds the `GET /order` URL. Expects params already validated. */
export function buildOrderUrl(
  baseUrl: string,
  params: JupiterOrderParams,
  referral?: JupiterReferralConfig,
): string {
  const query = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.rawAmount,
    taker: params.taker,
  });
  if (params.slippageBps !== undefined) {
    query.set('slippageBps', String(params.slippageBps));
  }
  if (params.excludeRouters !== undefined && params.excludeRouters.length > 0) {
    query.set('excludeRouters', params.excludeRouters.join(','));
  }
  if (referral) {
    query.set('referralAccount', referral.account);
    query.set('referralFee', String(referral.feeBps));
  }
  return `${normalizeBaseUrl(baseUrl)}/order?${query.toString()}`;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function nonEmptyStr(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parsePlatformFee(value: unknown): JupiterPlatformFee | null {
  if (!isObject(value)) return null;
  return { amount: str(value.amount), feeBps: num(value.feeBps), feeMint: str(value.feeMint) };
}

/** Normalizes a 200 `/order` body. Returns null when required fields are missing. */
export function parseOrderResponse(body: unknown): JupiterOrder | null {
  if (!isObject(body)) return null;
  const requestId = nonEmptyStr(body.requestId);
  const inputMint = str(body.inputMint);
  const outputMint = str(body.outputMint);
  const inAmount = str(body.inAmount);
  const outAmount = str(body.outAmount);
  if (!requestId || !inputMint || !outputMint || !inAmount || !outAmount) return null;

  const router = str(body.router);
  const transaction = nonEmptyStr(body.transaction);
  let error: JupiterOrderError | null = null;
  if (transaction === null) {
    const code = num(body.errorCode);
    error = {
      code,
      reason: orderErrorReason(router, code),
      message:
        nonEmptyStr(body.errorMessage) ??
        nonEmptyStr(body.error) ??
        'Jupiter returned no transaction for this taker',
    };
  }

  return {
    requestId,
    inputMint,
    outputMint,
    inAmount,
    outAmount,
    otherAmountThreshold: str(body.otherAmountThreshold),
    slippageBps: num(body.slippageBps),
    priceImpact: num(body.priceImpact),
    router,
    mode: str(body.mode),
    taker: str(body.taker),
    transaction,
    transactionVersion: num(body.transactionVersion),
    lastValidBlockHeight: str(body.lastValidBlockHeight),
    expireAt: str(body.expireAt),
    gasless: body.gasless === true,
    signatureFeePayer: nonEmptyStr(body.signatureFeePayer),
    signatureFeeLamports: num(body.signatureFeeLamports),
    prioritizationFeePayer: nonEmptyStr(body.prioritizationFeePayer),
    prioritizationFeeLamports: num(body.prioritizationFeeLamports),
    rentFeePayer: nonEmptyStr(body.rentFeePayer),
    rentFeeLamports: num(body.rentFeeLamports),
    feeBps: num(body.feeBps),
    feeMint: str(body.feeMint),
    platformFee: parsePlatformFee(body.platformFee),
    referralAccount: nonEmptyStr(body.referralAccount),
    error,
  };
}

/** Normalizes a 200 `/execute` body. Returns null when `status` is missing. */
export function parseExecuteResponse(body: unknown): JupiterExecuteResult | null {
  if (!isObject(body)) return null;
  const status = str(body.status);
  if (status === null) return null;
  const signature = nonEmptyStr(body.signature);
  const code = num(body.code);
  if (status === 'Success' && signature !== null && (code === null || code === 0)) {
    return {
      ok: true,
      status: 'Success',
      signature,
      slot: str(body.slot),
      totalInputAmount: str(body.totalInputAmount),
      totalOutputAmount: str(body.totalOutputAmount),
      inputAmountResult: str(body.inputAmountResult),
      outputAmountResult: str(body.outputAmountResult),
    };
  }
  return {
    ok: false,
    status,
    code,
    message: nonEmptyStr(body.error) ?? describeExecuteCode(code),
    signature,
  };
}

/**
 * True when someone other than the taker pays the signature fee (spec §4.2:
 * `signatureFeePayer !== taker`). This is the check Jupiter documents as deterministic; it covers
 * automatic Jupiter sponsorship, JupiterZ market makers and integrator `payer`. When the response
 * has no `signatureFeePayer`, falls back to Jupiter's `gasless` flag.
 */
export function isGaslessOrder(
  order: Pick<JupiterOrder, 'signatureFeePayer' | 'gasless'>,
  taker: string,
): boolean {
  if (order.signatureFeePayer !== null) return order.signatureFeePayer !== taker;
  return order.gasless;
}

export function createJupiterClient(options: JupiterClientOptions): JupiterClient {
  const { apiKey, referral, timeoutMs } = options;
  if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.trim() === '')) {
    throw new JupiterValidationError('apiKey', 'must be a non-empty string when set');
  }
  if (referral) validateReferral(referral);
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new JupiterValidationError('timeoutMs', 'must be a positive integer');
  }
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? JUPITER_SWAP_V2_BASE_URL);
  const fetchImpl = options.fetch ?? globalThis.fetch;

  /** Removes the API key from any upstream text, should a server ever echo it. */
  function sanitize(text: string): string {
    const redacted = apiKey === undefined ? text : text.split(apiKey).join('[redacted]');
    return redacted.slice(0, MAX_UPSTREAM_MESSAGE_LENGTH);
  }

  async function request(
    label: string,
    url: string,
    init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: init.method,
        body: init.body,
        headers: {
          ...init.headers,
          accept: 'application/json',
          ...(apiKey !== undefined && { 'x-api-key': apiKey }),
        },
        signal: timeoutMs !== undefined ? AbortSignal.timeout(timeoutMs) : undefined,
      });
    } catch (cause) {
      const reason =
        cause instanceof Error && cause.name === 'TimeoutError'
          ? `timed out after ${timeoutMs} ms`
          : `network error${cause instanceof Error ? `: ${sanitize(cause.message)}` : ''}`;
      throw new JupiterHttpError(null, `${label} ${reason}`, null, null, { cause });
    }

    const text = await response.text().catch(() => '');
    let body: unknown;
    try {
      body = text === '' ? null : JSON.parse(text);
    } catch {
      body = null;
    }

    if (!response.ok) {
      const detail = isObject(body) ? (nonEmptyStr(body.error) ?? nonEmptyStr(body.message)) : null;
      const code = isObject(body) ? num(body.code) : null;
      const signature = isObject(body) ? nonEmptyStr(body.signature) : null;
      const suffix = detail ? `: ${sanitize(detail)}` : '';
      throw new JupiterHttpError(
        response.status,
        `${label} failed with HTTP ${response.status}${suffix}`,
        code,
        signature,
      );
    }
    if (body === null) {
      throw new JupiterHttpError(response.status, `${label} returned a non-JSON body`);
    }
    return body;
  }

  return {
    async getOrder(params: JupiterOrderParams): Promise<JupiterOrder> {
      validateOrderParams(params);
      const body = await request('GET /order', buildOrderUrl(baseUrl, params, referral), {
        method: 'GET',
      }).catch((error: unknown) => {
        if (error instanceof JupiterHttpError && error.status === 400) {
          throw new JupiterNoQuoteError(error.message, { cause: error });
        }
        throw error;
      });
      const order = parseOrderResponse(body);
      if (!order) {
        throw new JupiterHttpError(200, 'GET /order returned an unexpected body');
      }
      return order;
    },

    async execute(params: JupiterExecuteParams): Promise<JupiterExecuteResult> {
      validateExecuteParams(params);
      const body = await request('POST /execute', `${baseUrl}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          signedTransaction: params.signedTransaction,
          requestId: params.requestId,
        }),
      });
      const result = parseExecuteResponse(body);
      if (!result) {
        throw new JupiterHttpError(200, 'POST /execute returned an unexpected body');
      }
      return result;
    },
  };
}

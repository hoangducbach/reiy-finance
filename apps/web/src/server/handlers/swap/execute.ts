import { invalidateWallet } from '@reiy/cache';
import type { Cache } from '@reiy/cache';
import { JupiterHttpError } from '@reiy/jupiter';
import type { JupiterExecuteResult } from '@reiy/jupiter';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import { ApiError } from '@/server/http';
import { MAX_BODY_LENGTH, noStoreDataResponse, parseJsonBody, solanaAddress } from './shared';

export type SwapExecuteDeps = Pick<ServerDeps, 'jupiter' | 'cache'>;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_REQUEST_ID_LENGTH = 256;

export const swapExecuteBodySchema = z.strictObject({
  signedTransaction: z
    .string()
    .max(MAX_BODY_LENGTH)
    .refine((tx) => tx.length > 0 && tx.length % 4 === 0 && BASE64.test(tx), 'must be base64'),
  requestId: z
    .string()
    .max(MAX_REQUEST_ID_LENGTH)
    .refine((id) => id.trim() !== '', 'must not be empty'),
  taker: solanaAddress,
});

/**
 * Deletes the taker's cached balances and PnL. A cache outage is logged and swallowed: the trade
 * has already been sent, so the response must still say so. Stale entries expire with their TTL.
 */
async function invalidateWalletSafely(cache: Cache, taker: string): Promise<void> {
  try {
    await invalidateWallet(cache, taker);
  } catch (error) {
    console.error(`[bff] could not invalidate the wallet cache of ${taker}`, error);
  }
}

/**
 * `POST /api/swap/execute`: forwards the signed transaction to Jupiter `/execute`. See API.md,
 * "Swap".
 *
 * - `Success`: the trade landed, so the taker's wallet cache is deleted.
 * - Failure result: `200 { status: 'Failed', ... }`; the cache is kept (the trade did not land).
 * - HTTP error that carries a signature: Jupiter broadcast the transaction but the call failed
 *   afterwards (e.g. timeout while confirming), so the trade may still land. The response is
 *   `502` with the signature in `details`, so the client can track it on chain, and the cache is
 *   deleted anyway: a needless refetch is cheap, a stale balance after a real trade is not.
 */
export async function handleSwapExecute(
  request: Request,
  deps: SwapExecuteDeps,
): Promise<Response> {
  const body = await parseJsonBody(request, swapExecuteBodySchema);

  let result: JupiterExecuteResult;
  try {
    result = await deps.jupiter.execute({
      signedTransaction: body.signedTransaction,
      requestId: body.requestId,
    });
  } catch (error) {
    if (error instanceof JupiterHttpError && error.signature !== null) {
      console.error(
        `[bff] jupiter /execute failed after broadcasting ${error.signature}: ${error.message}`,
      );
      await invalidateWalletSafely(deps.cache, body.taker);
      throw new ApiError(
        502,
        'UPSTREAM_ERROR',
        'jupiter request failed; the transaction may still land, check its signature',
        { signature: error.signature, code: error.code },
      );
    }
    throw error;
  }

  if (!result.ok) {
    return noStoreDataResponse({
      status: 'Failed' as const,
      code: result.code,
      message: result.message,
      signature: result.signature,
    });
  }

  await invalidateWalletSafely(deps.cache, body.taker);
  return noStoreDataResponse({
    status: 'Success' as const,
    signature: result.signature,
    slot: result.slot,
    totalInputAmount: result.totalInputAmount,
    totalOutputAmount: result.totalOutputAmount,
    inputAmountResult: result.inputAmountResult,
    outputAmountResult: result.outputAmountResult,
  });
}

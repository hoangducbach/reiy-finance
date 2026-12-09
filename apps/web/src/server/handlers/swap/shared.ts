import { z } from 'zod';
import { ApiError, jsonResponse } from '@/server/http';
import { isSolanaAddress } from '@/server/solana/address';

/** Swap bodies are small (a signed transaction is under 2 KB of base64). */
export const MAX_BODY_LENGTH = 16 * 1024;

/**
 * Reads the request body as JSON and parses it with `schema`.
 *
 * @throws ApiError 400 when the body is too large or not valid JSON.
 * @throws ZodError (mapped to 400 by `withErrorHandling`) when it does not match `schema`.
 */
export async function parseJsonBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S>> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'Request body could not be read');
  }
  if (text.length > MAX_BODY_LENGTH) {
    throw new ApiError(400, 'BAD_REQUEST', 'Request body is too large');
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'Request body must be valid JSON');
  }
  return schema.parse(body);
}

/** A canonical base58 Solana address (32-byte public key). */
export const solanaAddress = z
  .string()
  .refine((value) => isSolanaAddress(value), 'must be a base58 Solana address');

/** `200 { data }` that no cache may store: quotes and execution results are per user and live. */
export function noStoreDataResponse<T>(data: T): Response {
  return jsonResponse({ data }, { headers: { 'cache-control': 'no-store' } });
}

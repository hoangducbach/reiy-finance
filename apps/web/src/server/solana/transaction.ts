import { VersionedTransaction } from '@solana/web3.js';

/** A base64 transaction could not be decoded as a Solana legacy or v0 transaction. */
export class TransactionDecodeError extends Error {
  override readonly name = 'TransactionDecodeError';
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Addresses that must sign `base64Tx`, in message order: the first `numRequiredSignatures` static
 * account keys of the message (the fee payer first).
 *
 * Accepts the wire format of both legacy and v0 transactions (signature slots, then the message;
 * `VersionedTransaction.deserialize` reads the version prefix and falls back to legacy).
 *
 * @throws TransactionDecodeError when the input is not base64 or not a well-formed transaction.
 */
export function requiredSigners(base64Tx: string): string[] {
  if (base64Tx.length % 4 !== 0 || !BASE64.test(base64Tx)) {
    throw new TransactionDecodeError('Transaction is not a base64 string');
  }
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(Buffer.from(base64Tx, 'base64'));
  } catch (cause) {
    throw new TransactionDecodeError('Transaction could not be deserialized', { cause });
  }
  const { header, staticAccountKeys } = transaction.message;
  const count = header.numRequiredSignatures;
  // web3.js does not check these: a truncated message can still deserialize to garbage counts.
  if (count < 1 || count > staticAccountKeys.length || transaction.signatures.length !== count) {
    throw new TransactionDecodeError('Transaction has an inconsistent signer header');
  }
  return staticAccountKeys.slice(0, count).map((key) => key.toBase58());
}

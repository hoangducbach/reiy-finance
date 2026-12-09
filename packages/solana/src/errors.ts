/** The given string is not a valid base58-encoded 32-byte Solana address. */
export class InvalidMintAddressError extends Error {
  override readonly name = 'InvalidMintAddressError';

  constructor(
    readonly mint: string,
    options?: { cause?: unknown },
  ) {
    super(`Invalid mint address: ${JSON.stringify(mint)}`, options);
  }
}

/** The RPC node returned no account for the mint address. */
export class MintAccountNotFoundError extends Error {
  override readonly name = 'MintAccountNotFoundError';

  constructor(readonly mint: string) {
    super(`Mint account not found: ${mint}`);
  }
}

/**
 * The account exists but is not a usable token mint: wrong owner program, not mint data, or not
 * initialized. Usually a caller passed a wallet or token-account address instead of a mint.
 */
export class NotAMintAccountError extends Error {
  override readonly name = 'NotAMintAccountError';

  constructor(
    readonly mint: string,
    reason: string,
    options?: { cause?: unknown },
  ) {
    super(`Account ${mint} is not a token mint: ${reason}`, options);
  }
}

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

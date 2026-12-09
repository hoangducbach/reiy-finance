const SYMBOL_PATTERN = /^[A-Z.]{1,10}$/;

/** The input is not a valid US stock symbol. */
export class InvalidSymbolError extends Error {
  override readonly name = 'InvalidSymbolError';
}

/** The provider has no quote for this symbol. */
export class SymbolNotFoundError extends Error {
  override readonly name = 'SymbolNotFoundError';

  constructor(
    readonly symbol: string,
    readonly provider: string,
  ) {
    super(`${provider}: no quote for symbol ${symbol}`);
  }
}

/** Trim and uppercase a US stock symbol; throw if it is not 1–10 of [A-Z.]. */
export function normalizeSymbol(input: string): string {
  const symbol = input.trim().toUpperCase();
  if (!SYMBOL_PATTERN.test(symbol)) {
    throw new InvalidSymbolError(
      `Invalid stock symbol ${JSON.stringify(input.slice(0, 20))}: expected 1-10 characters of A-Z or "."`,
    );
  }
  return symbol;
}

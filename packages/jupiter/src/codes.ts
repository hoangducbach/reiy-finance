import type { JupiterOrderErrorReason } from './types.js';

/**
 * Maps `/order` `router` + `errorCode` to a reason. Codes come from the Swap V2 docs
 * ("/order error codes"); the same number means different things for JupiterZ.
 */
export function orderErrorReason(
  router: string | null,
  errorCode: number | null,
): JupiterOrderErrorReason {
  if (router === 'jupiterz') {
    switch (errorCode) {
      case 1:
        return 'INSUFFICIENT_FUNDS';
      case 2:
        return 'MISSING_TOKEN_ACCOUNT';
      case 3:
        return 'QUOTE_NOT_BUILDABLE';
      default:
        return 'UNKNOWN';
    }
  }
  if (router === 'metis' || router === 'dflow' || router === 'okx') {
    switch (errorCode) {
      case 1:
        return 'INSUFFICIENT_FUNDS';
      case 2:
        return 'INSUFFICIENT_SOL_FOR_GAS';
      case 3:
        return 'BELOW_GASLESS_MINIMUM';
      default:
        return 'UNKNOWN';
    }
  }
  return 'UNKNOWN';
}

/** `/execute` `code` values from the Swap V2 docs. 0 is success. */
export const EXECUTE_CODE_DESCRIPTIONS: Readonly<Record<number, string>> = {
  0: 'Transaction confirmed',
  [-1]: 'Missing cached order (requestId not found or expired)',
  [-2]: 'Invalid signed transaction',
  [-3]: 'Invalid message bytes',
  [-1000]: 'Failed to land',
  [-1001]: 'Unknown error',
  [-1002]: 'Invalid transaction',
  [-1003]: 'Transaction not fully signed',
  [-1004]: 'Invalid block height',
  [-1005]: 'Transaction expired before it landed',
  [-2000]: 'RFQ failed to land',
  [-2001]: 'RFQ unknown error',
  [-2002]: 'RFQ invalid payload',
  [-2003]: 'RFQ quote expired',
  [-2004]: 'RFQ swap rejected',
};

export function describeExecuteCode(code: number | null): string {
  return (code !== null ? EXECUTE_CODE_DESCRIPTIONS[code] : undefined) ?? 'Swap execution failed';
}

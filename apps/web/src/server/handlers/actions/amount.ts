import { ApiError } from '@/server/http';

/** USDC has 6 decimals on Solana. */
export const USDC_DECIMALS = 6;

/**
 * Largest buy a Blink may request, in USDC. Blinks are public, unauthenticated URLs that anyone can
 * embed, so the cap limits abuse (large orders built under our domain, Jupiter quota burned on
 * unrealistic sizes). Bigger trades go through the app's own swap flow.
 */
export const MAX_ACTION_USDC_AMOUNT = 10_000;

/** Plain decimal: digits, optionally a dot and 1 to 6 digits. No sign, exponent or spaces. */
const USDC_AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,6}))?$/;

const USDC_SCALE = 10n ** BigInt(USDC_DECIMALS);
const MAX_RAW_AMOUNT = BigInt(MAX_ACTION_USDC_AMOUNT) * USDC_SCALE;

/** Pattern advertised to blink clients for the custom amount input (same rule as the server). */
export const USDC_AMOUNT_INPUT_PATTERN = '^\\d+(\\.\\d{1,6})?$';

/**
 * Parses a USDC amount in UI units (such as `25` or `12.5`) into raw base units with exact bigint
 * math.
 *
 * @throws ApiError(400) when the value is missing, not a plain decimal with at most 6 decimals,
 *   zero, or above {@link MAX_ACTION_USDC_AMOUNT}.
 */
export function parseUsdcAmount(value: string | null | undefined): bigint {
  if (value === null || value === undefined || value === '') {
    throw new ApiError(400, 'BAD_REQUEST', 'Missing amount');
  }
  const match = USDC_AMOUNT_PATTERN.exec(value);
  if (!match) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      'Amount must be a positive USDC amount with at most 6 decimals, such as 25 or 12.5',
    );
  }
  const [, whole = '0', fraction = ''] = match;
  const raw = BigInt(whole) * USDC_SCALE + BigInt(fraction.padEnd(USDC_DECIMALS, '0'));
  if (raw <= 0n) {
    throw new ApiError(400, 'BAD_REQUEST', 'Amount must be greater than 0');
  }
  if (raw > MAX_RAW_AMOUNT) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      `Amount must be at most ${MAX_ACTION_USDC_AMOUNT.toLocaleString('en-US')} USDC`,
    );
  }
  return raw;
}

/** Raw USDC base units back to a display string without trailing zeros (`25000000n` → `25`). */
export function formatUsdcAmount(raw: bigint): string {
  const whole = raw / USDC_SCALE;
  const fraction = (raw % USDC_SCALE).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

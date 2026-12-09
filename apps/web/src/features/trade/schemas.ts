import { z } from 'zod';
import { checkUsdcAmount } from './amount';

/** A USDC amount with the BFF's rules (see `checkUsdcAmount`). Output is the trimmed string. */
export const usdcAmountSchema = z.string().transform((value, ctx) => {
  const check = checkUsdcAmount(value);
  if (!check.ok) {
    ctx.addIssue({ code: 'custom', message: check.error });
    return z.NEVER;
  }
  return check.amount;
});

export const amountFormSchema = z.object({ amount: usdcAmountSchema });

export type AmountFormInput = z.input<typeof amountFormSchema>;
export type AmountFormOutput = z.output<typeof amountFormSchema>;

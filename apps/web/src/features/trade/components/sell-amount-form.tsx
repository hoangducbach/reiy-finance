'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useMemo, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { GlassControl } from '@/components/glass';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatTokenAmount } from '@/lib/format';
import { cn } from '@/lib/utils';
import { checkSellAmount, percentOfBalance, SELL_PERCENTS } from '../sell-amount';

export interface SellAmountFormProps {
  /** Held balance as a decimal string, if known: bounds the amount and feeds the quick picks. */
  balance: string | null;
  symbol: string;
  defaultAmount: string;
  onSubmit: (amount: string) => void;
  /** The submit button (type="submit") and any secondary action. */
  children: ReactNode;
  className?: string;
}

function sellSchema(balance: string | null) {
  return z.object({
    amount: z.string().transform((value, ctx) => {
      const check = checkSellAmount(value, balance);
      if (!check.ok) {
        ctx.addIssue({ code: 'custom', message: check.error });
        return z.NEVER;
      }
      return check.amount;
    }),
  });
}

/**
 * How many tokens to sell, in token units, validated like the BFF before anything is sent: a
 * plain decimal above 0, at most the held balance. 25 / 50 / 75 % and Max fill the field from the
 * balance with string maths (AGENTS.md invariant 1).
 */
export function SellAmountForm({
  balance,
  symbol,
  defaultAmount,
  onSubmit,
  children,
  className,
}: SellAmountFormProps) {
  const id = useId();
  const schema = useMemo(() => sellSchema(balance), [balance]);
  const form = useForm<{ amount: string }, unknown, { amount: string }>({
    resolver: zodResolver(schema),
    defaultValues: { amount: defaultAmount },
    mode: 'onTouched',
  });
  const amount = form.watch('amount') ?? '';
  const error = form.formState.errors.amount;
  const hintId = `${id}-hint`;

  return (
    <form
      noValidate
      className={cn('flex flex-col gap-4', className)}
      onSubmit={form.handleSubmit((values) => onSubmit(values.amount))}
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={`${id}-amount`} className="text-sm text-muted-foreground">
          Amount to sell
        </FieldLabel>
        <div className="relative">
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={hintId}
            className="h-12 pr-24 text-lg tabular-nums md:text-lg"
            {...form.register('amount')}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-mono text-xs tracking-[0.12em] text-muted-foreground">
            {symbol}
          </span>
        </div>
        <div id={hintId} aria-live="polite">
          {error ? (
            <FieldError className="text-negative">{error.message}</FieldError>
          ) : (
            <FieldDescription>
              {balance
                ? `You hold ${formatTokenAmount(balance, { maxDecimals: 6 })} ${symbol}. You receive USDC.`
                : 'You receive USDC.'}
            </FieldDescription>
          )}
        </div>
      </Field>
      {balance ? (
        <GlassControl focusRing={false} className="w-full">
          <div
            role="group"
            aria-label="Share of your balance"
            className="grid grid-cols-4 gap-1 p-1"
          >
            {SELL_PERCENTS.map((percent) => {
              const value = percentOfBalance(balance, percent);
              const pressed = value !== null && amount.trim() === value;
              return (
                <button
                  key={percent}
                  type="button"
                  aria-pressed={pressed}
                  disabled={value === null}
                  onClick={() =>
                    value !== null &&
                    form.setValue('amount', value, {
                      shouldValidate: true,
                      shouldDirty: true,
                      shouldTouch: true,
                    })
                  }
                  className={cn(
                    'h-11 min-w-11 cursor-pointer rounded-full text-sm font-medium tabular-nums transition-colors duration-150',
                    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    pressed
                      ? 'bg-foreground/14 text-foreground shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_28%,transparent)]'
                      : 'text-muted-foreground hover:bg-foreground/6 hover:text-foreground',
                  )}
                >
                  {percent === 100 ? 'Max' : `${percent}%`}
                </button>
              );
            })}
          </div>
        </GlassControl>
      ) : null}
      {children}
    </form>
  );
}

'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { GlassControl } from '@/components/glass';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { checkUsdcAmount, GASLESS_WARNING, QUICK_AMOUNTS_USDC } from '../amount';
import { amountFormSchema, type AmountFormInput, type AmountFormOutput } from '../schemas';

export interface AmountFormProps {
  defaultAmount: string;
  onSubmit: (amount: string) => void;
  /** Rendered after the field: the submit button (type="submit") and any secondary action. */
  children: ReactNode;
  /** Read-only preview: shows the amount without letting it change (wallets not configured). */
  readOnly?: boolean;
  className?: string;
}

/**
 * USDC amount for a buy, validated like the BFF before anything is sent (FRONTEND.md §8). Under
 * $10 it warns but still lets the user try: Jupiter may still build a non-gasless order.
 */
export function AmountForm({
  defaultAmount,
  onSubmit,
  children,
  readOnly = false,
  className,
}: AmountFormProps) {
  const id = useId();
  const form = useForm<AmountFormInput, unknown, AmountFormOutput>({
    resolver: zodResolver(amountFormSchema),
    defaultValues: { amount: defaultAmount },
    mode: 'onTouched',
  });
  const amount = form.watch('amount');
  const check = checkUsdcAmount(amount ?? '');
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
          Amount
        </FieldLabel>
        <div className="relative">
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            readOnly={readOnly}
            aria-readonly={readOnly || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={hintId}
            className="h-12 pr-16 text-lg tabular-nums md:text-lg"
            {...form.register('amount')}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-mono text-xs tracking-[0.12em] text-muted-foreground">
            USDC
          </span>
        </div>
        <div id={hintId} aria-live="polite">
          {error ? (
            <FieldError className="text-negative">{error.message}</FieldError>
          ) : check.ok && check.belowGaslessMinimum ? (
            <FieldDescription className="flex items-center gap-1.5 text-warning">
              <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
              {GASLESS_WARNING}
            </FieldDescription>
          ) : (
            <FieldDescription>
              Paid in USDC. Trades of about $10 or more are usually gas-free.
            </FieldDescription>
          )}
        </div>
      </Field>
      <QuickAmounts
        current={amount ?? ''}
        disabled={readOnly}
        onPick={(value) =>
          // Same path as typing: the resolver re-validates, so an old error clears at once.
          form.setValue('amount', value, {
            shouldValidate: true,
            shouldDirty: true,
            shouldTouch: true,
          })
        }
      />
      {children}
    </form>
  );
}

/**
 * $10 / $20 / $50 / $100 in one liquid-glass segmented control. Each chip writes its amount into
 * the field as a decimal string; the chip matching the field is pressed (`aria-pressed`), shown by
 * a lit fill and white text, not by color alone.
 */
function QuickAmounts({
  current,
  disabled,
  onPick,
}: {
  current: string;
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <GlassControl focusRing={false} className="w-full">
      <div role="group" aria-label="Quick amounts" className="grid grid-cols-4 gap-1 p-1">
        {QUICK_AMOUNTS_USDC.map((value) => {
          const pressed = current.trim() === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={pressed}
              disabled={disabled}
              onClick={() => onPick(value)}
              className={cn(
                'h-11 min-w-11 cursor-pointer rounded-full text-sm font-medium tabular-nums transition-colors duration-150',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                'disabled:cursor-not-allowed',
                pressed
                  ? 'bg-foreground/14 text-foreground shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_28%,transparent)]'
                  : 'text-muted-foreground hover:bg-foreground/6 hover:text-foreground',
              )}
            >
              ${value}
            </button>
          );
        })}
      </div>
    </GlassControl>
  );
}

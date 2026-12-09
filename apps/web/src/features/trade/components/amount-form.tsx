'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { checkUsdcAmount, GASLESS_WARNING } from '../amount';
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
      {children}
    </form>
  );
}

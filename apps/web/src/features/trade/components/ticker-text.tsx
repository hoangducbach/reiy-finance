'use client';

import { useReducedMotion } from 'motion/react';
import { NumberTicker } from '@/components/ui/number-ticker';
import { cn } from '@/lib/utils';

const GROUPED = /^\d{1,3}(,\d{3})*(\.\d+)?$/;

/**
 * Display only: the number NumberTicker should count to, or `null` when its en-US output would not
 * be exactly `text`. Never used for amount maths: the source of truth stays the decimal string.
 */
export function tickerTarget(text: string): { value: number; decimalPlaces: number } | null {
  if (!GROUPED.test(text)) return null;
  const decimalPlaces = text.split('.')[1]?.length ?? 0;
  const value = Number(text.replaceAll(',', ''));
  if (!Number.isSafeInteger(Math.round(value * 10 ** decimalPlaces))) return null;
  const rendered = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(value);
  return rendered === text ? { value, decimalPlaces } : null;
}

/**
 * An already formatted figure (`1,234.5`, with an optional unit) that counts up when it appears.
 * Screen readers and tests read the exact string; the animated copy is aria-hidden. With reduced
 * motion, or when the count could not land on exactly the same text, it is plain text.
 */
export function TickerText({
  text,
  unit,
  className,
}: {
  text: string;
  unit?: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const full = unit ? `${text} ${unit}` : text;
  const target = reduceMotion ? null : tickerTarget(text);
  if (target === null) return <span className={className}>{full}</span>;
  return (
    <span className={cn('whitespace-nowrap', className)}>
      <span className="sr-only">{full}</span>
      <span aria-hidden="true" data-testid="ticker">
        <NumberTicker
          value={target.value}
          decimalPlaces={target.decimalPlaces}
          className="tracking-normal text-inherit dark:text-inherit"
        />
        {unit ? ` ${unit}` : null}
      </span>
    </span>
  );
}

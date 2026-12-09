'use client';

import { Info, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { isBffError } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { useTokenSafety } from '../hooks';
import { describeSafety, type SafetyTone } from '../safety-text';

const TONE_ICON = { blocking: TriangleAlert, ok: ShieldCheck, notice: Info } as const;

const TONE_CLASS: Record<SafetyTone, { icon: string; text: string }> = {
  blocking: { icon: 'text-warning', text: 'text-foreground font-medium' },
  ok: { icon: 'text-positive', text: 'text-foreground font-medium' },
  notice: { icon: 'text-muted-foreground', text: 'text-muted-foreground' },
};

/**
 * Plain-language safety of one token, updated live from `/api/stream/safety`. The sheet owns the
 * subscription and passes it in, so the trade area reads the same report without a second stream.
 */
export function SafetySummary({
  safety,
  symbol,
}: {
  safety: ReturnType<typeof useTokenSafety>;
  symbol: string | null;
}) {
  const headingId = 'asset-safety-heading';

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h3 id={headingId} className="text-base font-medium text-foreground">
        Safety{symbol ? <span className="text-muted-foreground"> · {symbol}</span> : null}
      </h3>

      {safety.data ? (
        // Polite: reports change rarely (pause, multiplier window), and each change matters.
        <ul
          aria-live="polite"
          className="flex flex-col gap-3 rounded-xl border border-border bg-linear-to-b from-card to-background p-4"
        >
          {describeSafety(safety.data).map((line) => {
            const Icon = TONE_ICON[line.tone];
            return (
              <li key={line.id} className="flex items-start gap-3 text-sm leading-relaxed">
                <Icon
                  aria-hidden="true"
                  className={cn('mt-0.5 size-4 shrink-0', TONE_CLASS[line.tone].icon)}
                />
                <span className={TONE_CLASS[line.tone].text}>{line.text}</span>
              </li>
            );
          })}
        </ul>
      ) : safety.isError ? (
        <p
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/12 p-4 text-sm text-foreground"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {isBffError(safety.error, 'NOT_FOUND')
            ? 'This token was not found on Solana.'
            : 'The safety check is unavailable right now. Do not trade until it loads.'}
        </p>
      ) : (
        <div
          aria-busy="true"
          className="flex flex-col gap-3 rounded-xl border border-border bg-linear-to-b from-card to-background p-4"
        >
          <span className="sr-only">Checking the token…</span>
          <Skeleton className="h-4 w-40 bg-secondary motion-reduce:animate-none" />
          <Skeleton className="h-4 w-full bg-secondary motion-reduce:animate-none" />
          <Skeleton className="h-4 w-3/4 bg-secondary motion-reduce:animate-none" />
        </div>
      )}

      {safety.data && safety.streamStatus === 'error' ? (
        <p className="font-mono text-xs text-warning">
          Live check reconnecting… shown as last read.
        </p>
      ) : null}
    </section>
  );
}

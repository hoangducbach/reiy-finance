'use client';

import { Check } from 'lucide-react';
import { Premium } from '@/components/premium';
import { formatCompactUsd } from '@/features/market/format';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { TokenOption } from '../token-options';

/**
 * "Ways to own {asset} on Solana": one row per Solana token. Rows act as a single-choice list
 * (`aria-pressed`) that picks the token whose safety and trade area are shown.
 */
export function TokenOptionList({
  options,
  selectedMint,
  onSelect,
  hasReference,
}: {
  options: readonly TokenOption[];
  selectedMint: string | null;
  onSelect: (mint: string) => void;
  hasReference: boolean;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {options.map((option) => {
        const selected = option.mint === selectedMint;
        return (
          <li key={option.mint}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(option.mint)}
              className={cn(
                'flex min-h-11 w-full cursor-pointer flex-col gap-2 rounded-xl border px-4 py-3 text-left transition-colors duration-150',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                selected
                  ? 'border-border-strong bg-secondary'
                  : 'border-border bg-card hover:bg-popover',
              )}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="font-mono text-sm font-medium text-foreground">
                    {option.symbol}
                  </span>
                  {option.issuerName ? (
                    <span className="truncate text-sm text-muted-foreground">
                      {option.issuerName}
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-base text-foreground tabular-nums">
                    {formatUsd(option.priceUsd)}
                  </span>
                  {selected ? (
                    <Check aria-hidden="true" className="size-4 text-foreground" />
                  ) : null}
                </span>
              </span>

              <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <span className="flex gap-1.5">
                  {option.cheapest ? <OptionBadge>Cheapest</OptionBadge> : null}
                  {option.deepest ? <OptionBadge>Deepest</OptionBadge> : null}
                </span>
                <span className="flex flex-wrap items-center gap-x-3 font-mono text-xs text-muted-foreground tabular-nums">
                  {hasReference ? <Premium value={option.premiumPct} /> : null}
                  <span>reserve {formatCompactUsd(option.reserveUsd)}</span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function OptionBadge({ children }: { children: string }) {
  return (
    <span className="rounded-full border border-border-strong px-2 py-0.5 font-mono text-[11px] tracking-[0.12em] text-foreground uppercase">
      {children}
    </span>
  );
}

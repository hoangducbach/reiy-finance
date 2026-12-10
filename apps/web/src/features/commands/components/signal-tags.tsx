'use client';

import type { Command, SignalConfidenceLevel } from '@reiy/core';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { buySignals, confidenceHint, confidenceTagText, impactText, sizeText } from '../signals';

/**
 * The level is in the words ("Rare"); the tone only adds emphasis, so nothing relies on color
 * (WCAG 1.4.1). Monochrome: a rare signal reads brighter, a common one recedes.
 */
const LEVEL_TONE: Record<SignalConfidenceLevel, string> = {
  rare: 'border-foreground/40 bg-foreground/10 text-foreground',
  uncommon: 'border-foreground/20 bg-foreground/5 text-foreground/90',
  common: 'border-border text-muted-foreground',
};

/**
 * A buy command's sizing and confidence as compact tags (spec §8.6): "Size ≤ $3,200 · impact
 * 0.1% at $20" and "Rare · 2.1σ" with a one-sentence tooltip. Renders nothing when the command
 * carries neither. `relative` keeps the tooltip trigger above a card's stretched link.
 */
export function SignalTags({ command, className }: { command: Command; className?: string }) {
  const signals = buySignals(command);
  if (signals === null) return null;
  const { maxSizeUsd, impactPct, confidence } = signals;
  const sizing = [
    maxSizeUsd !== null ? sizeText(maxSizeUsd) : null,
    impactPct !== null ? impactText(command, impactPct) : null,
  ].filter((part): part is string => part !== null);

  return (
    <ul
      aria-label="Order size and signal strength"
      className={cn(
        'relative flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-xs text-muted-foreground tabular-nums',
        className,
      )}
    >
      {sizing.length > 0 ? <li data-testid="signal-size">{sizing.join(' · ')}</li> : null}
      {confidence !== null ? (
        <li data-testid="signal-confidence">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`${confidenceTagText(confidence)}. ${confidenceHint(confidence)}`}
                  className={cn(
                    'relative inline-flex h-6 cursor-help items-center rounded-full border px-2.5 text-[11px] tracking-[0.08em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    // Pointer target of at least 24 px around the 24 px tag (WCAG 2.5.8).
                    "after:absolute after:-inset-y-2 after:-inset-x-1 after:content-['']",
                    LEVEL_TONE[confidence.level],
                  )}
                >
                  {confidenceTagText(confidence)}
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-64 text-sm">
                {confidenceHint(confidence)}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </li>
      ) : null}
    </ul>
  );
}

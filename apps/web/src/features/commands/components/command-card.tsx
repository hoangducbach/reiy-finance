'use client';

import type { Command, CommandSeverity } from '@reiy/core';
import { BadgePercent, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { memo } from 'react';
import { Premium } from '@/components/premium';
import { Button } from '@/components/ui/button';
import { formatCloseDate, formatCompactUsd, formatUsdAmount } from '@/features/market/format';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';

const SEVERITY: Record<
  CommandSeverity,
  { label: string; icon: LucideIcon; bar: string; badge: string }
> = {
  opportunity: {
    label: 'Opportunity',
    icon: BadgePercent,
    bar: 'bg-positive',
    badge: 'bg-positive/12 text-positive',
  },
  warning: {
    label: 'Warning',
    icon: TriangleAlert,
    bar: 'bg-warning',
    badge: 'bg-warning/12 text-warning',
  },
  info: {
    label: 'Info',
    icon: Info,
    bar: 'bg-border-strong',
    badge: 'bg-secondary text-muted-foreground',
  },
};

/** Visible label of the card's one action. */
export function actionLabel(command: Command): string {
  switch (command.action.kind) {
    case 'buy':
      return `Buy ${formatUsdAmount(command.action.suggestedAmountUsd) ?? '$20'}`;
    case 'sell':
      return 'Sell half';
    case 'view':
      return 'Why?';
  }
}

export interface CommandCardProps {
  command: Command;
  onOpen: (command: Command) => void;
}

/**
 * One command: the plain-language title is the focal point, the numbers behind it sit in one mono
 * line. The title is a button stretched over the card (`after:inset-0`), so the whole card opens
 * the asset sheet and stays one tab stop; the action button sits above it.
 */
export const CommandCard = memo(function CommandCard({ command, onOpen }: CommandCardProps) {
  const severity = SEVERITY[command.severity];
  const SeverityIcon = severity.icon;
  const { metrics, token } = command;
  const closeDate = formatCloseDate(metrics.referenceDate);
  const label = actionLabel(command);
  const titleId = `command-${command.id}-title`;

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-border bg-card transition-colors duration-200',
        'hover:border-border-strong hover:bg-popover',
        'has-[[data-card-link]:focus-visible]:outline-2 has-[[data-card-link]:focus-visible]:outline-offset-2 has-[[data-card-link]:focus-visible]:outline-ring',
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-0.5', severity.bar)} />

      <div className="flex flex-col gap-5 p-5 md:p-7">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-mono text-[11px] tracking-[0.12em] uppercase',
              severity.badge,
            )}
          >
            <SeverityIcon aria-hidden="true" className="size-3.5" />
            {severity.label}
          </span>
          <span className="truncate text-sm text-muted-foreground">{command.assetName}</span>
        </div>

        <h3
          id={titleId}
          className="text-xl leading-snug font-normal tracking-[-0.02em] text-balance text-foreground md:text-2xl"
        >
          <button
            type="button"
            data-card-link=""
            onClick={() => onOpen(command)}
            className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:content-['']"
          >
            {command.title}
          </button>
        </h3>

        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span className="text-foreground">{token.symbol}</span>
            <Dot />
            <span className="text-foreground">{formatUsd(metrics.priceUsd)}</span>
            {closeDate ? (
              <>
                <Dot />
                <span>vs NYSE close {closeDate}</span>
              </>
            ) : null}
            {metrics.premiumPct !== null ? (
              <>
                <Dot />
                <Premium value={metrics.premiumPct} suffix="" />
              </>
            ) : null}
            {metrics.reserveUsd !== null ? (
              <>
                <Dot />
                <span>reserve {formatCompactUsd(metrics.reserveUsd)}</span>
              </>
            ) : null}
          </p>

          <Button
            variant={command.action.kind === 'buy' ? 'default' : 'outline'}
            onClick={() => onOpen(command)}
            aria-label={`${label} — ${token.symbol}`}
            className="relative h-11 min-w-11 cursor-pointer self-start px-5 text-sm md:self-auto"
          >
            {label}
          </Button>
        </div>
      </div>
    </article>
  );
});

function Dot() {
  return <span aria-hidden="true">·</span>;
}

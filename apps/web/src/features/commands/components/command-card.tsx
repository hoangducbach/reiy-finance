'use client';

import type { Command, CommandSeverity } from '@reiy/core';
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgePercent,
  Info,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { memo } from 'react';
import { Premium } from '@/components/premium';
import { BorderBeam } from '@/components/ui/border-beam';
import { Button } from '@/components/ui/button';
import { MagicCard } from '@/components/ui/magic-card';
import { ShineBorder } from '@/components/ui/shine-border';
import {
  formatCloseDate,
  formatCompactUsd,
  formatPremiumRelative,
  formatUsdAmount,
} from '@/features/market/format';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { DEMO_ISSUER_ID } from '@/features/assets/hooks';
import { ShareMenu } from '@/features/share/components/share-menu';
import { isShareableCommand } from '@/features/share/links';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SignalTags } from './signal-tags';

/**
 * `glow` is the cursor spotlight (MagicCard): mostly white, tinted by the signal at low strength,
 * so a card never reads as a colored block. `edge` tints the lit part of the border.
 */
const SEVERITY: Record<
  CommandSeverity,
  { label: string; icon: LucideIcon; bar: string; badge: string; glow: string; edge: string }
> = {
  opportunity: {
    label: 'Opportunity',
    icon: BadgePercent,
    bar: 'bg-positive',
    badge: 'bg-positive/12 text-positive',
    glow: 'color-mix(in oklab, color-mix(in oklab, var(--foreground) 70%, var(--positive)) 9%, transparent)',
    edge: 'color-mix(in oklab, var(--positive) 45%, var(--border))',
  },
  warning: {
    label: 'Warning',
    icon: TriangleAlert,
    bar: 'bg-warning',
    badge: 'bg-warning/12 text-warning',
    glow: 'color-mix(in oklab, color-mix(in oklab, var(--foreground) 70%, var(--warning)) 9%, transparent)',
    edge: 'color-mix(in oklab, var(--warning) 45%, var(--border))',
  },
  info: {
    label: 'Info',
    icon: Info,
    bar: 'bg-border-strong',
    badge: 'bg-secondary text-muted-foreground',
    glow: 'color-mix(in oklab, var(--foreground) 8%, transparent)',
    edge: 'var(--border-strong)',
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
  /** The card itself: opens the asset sheet. */
  onOpen: (command: Command) => void;
  /** The action button: starts the trade (buy, sell) or explains (view). */
  onAction: (command: Command) => void;
  /** The first command of the feed: a slow light beam runs along its edge. */
  featured?: boolean;
}

/**
 * One command: the plain-language title is the focal point, the numbers behind it sit in one mono
 * line. The title is a button stretched over the card (`after:inset-0`), so the whole card opens
 * the asset sheet and stays one tab stop; the action button sits above it.
 *
 * Depth comes from light only: a cursor spotlight on every card, a beam on the featured card and
 * a warning-toned shine on warnings (never both on one card). Edge effects are decorative and
 * stop with prefers-reduced-motion.
 */
export const CommandCard = memo(function CommandCard({
  command,
  onOpen,
  onAction,
  featured = false,
}: CommandCardProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const severity = SEVERITY[command.severity];
  const SeverityIcon = severity.icon;
  const { metrics, token } = command;
  const closeDate = formatCloseDate(metrics.referenceDate);
  const label = actionLabel(command);
  const titleId = `command-${command.id}-title`;
  const isWarning = command.severity === 'warning';
  const edge = isWarning ? 'shine' : featured && !reduceMotion ? 'beam' : null;

  return (
    <article
      aria-labelledby={titleId}
      data-edge={edge ?? undefined}
      className={cn(
        'relative rounded-2xl shadow-2xl shadow-black transition-transform duration-200 ease-out',
        'hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0',
        'has-[[data-card-link]:focus-visible]:outline-2 has-[[data-card-link]:focus-visible]:outline-offset-2 has-[[data-card-link]:focus-visible]:outline-ring',
      )}
    >
      <MagicCard
        className="rounded-2xl"
        gradientSize={280}
        gradientColor={severity.glow}
        gradientOpacity={1}
        gradientFrom="var(--foreground)"
        gradientTo={severity.edge}
      >
        <span
          aria-hidden="true"
          className={cn('absolute inset-y-6 left-0 w-0.5 rounded-r-full', severity.bar)}
        />

        <div className="flex flex-col gap-5 bg-linear-to-b from-foreground/5 via-transparent to-transparent p-5 md:p-7">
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
            <span className="flex min-w-0 items-center gap-2">
              {/* Decorative: the asset name is the text right next to it. */}
              <AssetTokenLogo
                assetImage={command.assetImage}
                fallbackText={token.symbol}
                issuerId={token.issuerId}
                size="sm"
              />
              <span className="truncate text-sm text-muted-foreground">{command.assetName}</span>
            </span>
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

          <SignalTags command={command} className="-mt-2" />

          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
              <span className="text-foreground">{token.symbol}</span>
              <Dot />
              <span className="text-foreground">{formatUsd(metrics.priceUsd)}</span>
              {command.action.kind === 'buy' && metrics.premiumPct !== null ? (
                <>
                  <Dot />
                  <Discount premiumPct={metrics.premiumPct} closeDate={closeDate} />
                </>
              ) : (
                <>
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
                </>
              )}
              {metrics.reserveUsd !== null ? (
                <>
                  <Dot />
                  <span>reserve {formatCompactUsd(metrics.reserveUsd)}</span>
                </>
              ) : null}
            </p>

            <div className="flex items-center gap-2 self-start md:self-auto">
              {/* The devnet demo token has no Blink; take-profit commands are personal sells. */}
              {token.issuerId !== DEMO_ISSUER_ID && isShareableCommand(command.type) ? (
                <ShareMenu
                  target={{
                    assetId: command.assetId,
                    mint: token.mint,
                    assetName: command.assetName,
                    symbol: token.symbol,
                  }}
                  command={{ title: command.title, type: command.type }}
                />
              ) : null}
              <Button
                variant={command.action.kind === 'buy' ? 'default' : 'outline'}
                onClick={() => onAction(command)}
                aria-label={`${label} — ${token.symbol}`}
                className={cn(
                  'relative h-11 min-w-11 cursor-pointer px-5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  command.action.kind === 'buy'
                    ? 'shadow-lg shadow-foreground/10'
                    : 'bg-background/60 backdrop-blur-sm',
                )}
              >
                {label}
              </Button>
            </div>
          </div>
        </div>
      </MagicCard>

      {edge === 'beam' ? (
        <div
          aria-hidden="true"
          data-testid="command-beam"
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
        >
          <BorderBeam
            size={90}
            duration={9}
            colorFrom="var(--foreground)"
            colorTo="color-mix(in oklab, var(--foreground) 35%, transparent)"
          />
        </div>
      ) : null}
      {edge === 'shine' ? (
        <ShineBorder
          aria-hidden="true"
          data-testid="command-shine"
          borderWidth={1}
          duration={12}
          shineColor="var(--warning)"
        />
      ) : null}
    </article>
  );
});

/**
 * A buy command's discount is the reason to buy, not a loss: muted text with the arrow, so red
 * stays reserved for prices that actually moved down (design-system.md §2.2).
 */
function Discount({ premiumPct, closeDate }: { premiumPct: number; closeDate: string | null }) {
  const relative = formatPremiumRelative(premiumPct);
  const Icon = premiumPct < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <span className="inline-flex items-center gap-0.5 text-muted-foreground">
      {relative !== 'at' ? <Icon aria-hidden="true" className="size-3.5" /> : null}
      {relative} {closeDate ? `NYSE close ${closeDate}` : 'close'}
    </span>
  );
}

function Dot() {
  return <span aria-hidden="true">·</span>;
}

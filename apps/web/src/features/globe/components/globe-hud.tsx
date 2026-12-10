'use client';

import { X } from 'lucide-react';
import { forwardRef, type PointerEventHandler } from 'react';
import { AssetLogo } from '@/components/asset-logo';
import { GlassControl } from '@/components/glass';
import { Premium } from '@/components/premium';
import { Skeleton } from '@/components/ui/skeleton';
import { GlassPanel } from '@/features/deck/components/glass-panel';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { GlobeAsset } from '../globe-data';
import type { HudDetails } from '../hooks';
import { globeSafetyStatus } from '../safety';
import { SafetyStatus } from './safety-status';

export interface GlobeHudProps {
  asset: GlobeAsset;
  details: HudDetails;
  /** The screener is still loading: prices show a skeleton. */
  pricesLoading: boolean;
  onBuy: () => void;
  onDetails: () => void;
  /** Shown for a selected (not just hovered) asset. */
  onClose?: () => void;
  className?: string;
  onPointerEnter?: PointerEventHandler<HTMLElement>;
  onPointerLeave?: PointerEventHandler<HTMLElement>;
}

/**
 * The card a pin opens: logo, name, tokens, price, premium vs the NYSE close, safety and two
 * actions. Liquid glass with a tinted body, like the panels over the globe (design-system.md
 * §6.1), and one bright glass action.
 */
export const GlobeHud = forwardRef<HTMLElement, GlobeHudProps>(function GlobeHud(
  {
    asset,
    details,
    pricesLoading,
    onBuy,
    onDetails,
    onClose,
    className,
    onPointerEnter,
    onPointerLeave,
  },
  ref,
) {
  const tokens = details.tokens.length > 0 ? details.tokens : asset.tokens.map((t) => t.symbol);
  const safety = globeSafetyStatus(asset.safety, details.safety);
  const titleId = `globe-hud-${asset.id}`;

  return (
    <GlassPanel
      radius={20}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={cn('w-[17.5rem]', className)}
      bodyClassName="p-4 text-sm"
    >
      <section ref={ref} aria-labelledby={titleId} data-testid="globe-hud">
        <div className="flex items-start gap-3">
          <AssetLogo src={asset.image} fallbackText={asset.ticker} size="md" />
          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="truncate text-base leading-tight font-medium text-foreground"
            >
              {asset.name}
            </h3>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {tokens.length > 0 ? tokens.join(' · ') : asset.ticker}
            </p>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${asset.name}`}
              className="-mt-1.5 -mr-1.5 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </div>

        <dl className="mt-4 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2">
          <dt className="sr-only">Price</dt>
          <dd className="col-span-2 flex items-baseline justify-between gap-3">
            {pricesLoading && asset.priceUsd === null ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                {formatUsd(asset.priceUsd)}
              </span>
            )}
            <span className="text-xs">
              {asset.premiumPct !== null ? (
                <Premium value={asset.premiumPct} suffix="vs close" />
              ) : asset.change24hPct !== null ? (
                <Premium value={asset.change24hPct} suffix="24h" />
              ) : null}
            </span>
          </dd>
          <dt className="font-mono text-[0.6875rem] tracking-[0.16em] text-muted-foreground uppercase">
            {asset.location?.kind === 'exchange' ? 'Listed' : 'HQ'}
          </dt>
          <dd className="truncate text-right text-xs text-muted-foreground">
            {asset.location?.city ?? '—'}
          </dd>
          <dt className="font-mono text-[0.6875rem] tracking-[0.16em] text-muted-foreground uppercase">
            Safety
          </dt>
          <dd className="text-right text-xs" aria-live="polite">
            {details.loading && !details.safety && asset.safety === 'unknown' ? (
              <Skeleton className="ml-auto h-4 w-24" aria-label="Checking safety" />
            ) : (
              <SafetyStatus status={safety} className="justify-end" />
            )}
          </dd>
        </dl>

        <div className="mt-4 flex gap-2">
          {safety.tone === 'blocking' ? null : (
            <GlassControl tone="bright" className="flex-1">
              <button
                type="button"
                onClick={onBuy}
                className="h-11 w-full cursor-pointer rounded-full px-4 text-sm font-medium outline-none"
              >
                Buy
              </button>
            </GlassControl>
          )}
          <button
            type="button"
            onClick={onDetails}
            className="h-11 flex-1 cursor-pointer rounded-full border border-border-strong px-4 text-sm font-medium text-foreground transition-colors hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Details
          </button>
        </div>
      </section>
    </GlassPanel>
  );
});

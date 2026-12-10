'use client';

import type { Command } from '@reiy/core';
import {
  ArrowDownRight,
  ArrowUpRight,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { GlassControl } from '@/components/glass';
import { Premium } from '@/components/premium';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { formatCompactUsd } from '@/features/market/format';
import { formatPct, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useScreener } from '../hooks';
import {
  buildMarketRows,
  filterMarketRows,
  MARKET_TAB_LABELS,
  MARKET_TABS,
  type MarketRow,
  type MarketTab,
} from '../markets';
import { MICRO_LABEL } from './command-stage';

export interface MarketsViewProps {
  commands: readonly Command[];
  onOpenAsset: (assetId: string, mint: string | null) => void;
}

/**
 * Prism-style market table: pill filters, a heat strip of the gaps to the NYSE close (number in
 * every tile, so colour is never the only signal) and a clean table with stacked logos. Rows are
 * the screener's listed stocks and ETFs, joined with the live feed for token, gap, liquidity and
 * safety.
 */
export function MarketsView({ commands, onOpenAsset }: MarketsViewProps) {
  const screener = useScreener();
  const [tab, setTab] = useState<MarketTab>('all');
  const rows = useMemo(
    () => buildMarketRows(screener.data ?? [], commands),
    [screener.data, commands],
  );
  const visible = filterMarketRows(rows, tab);
  const gaps = rows
    .filter((row) => row.premiumPct !== null)
    .sort((a, b) => (a.premiumPct ?? 0) - (b.premiumPct ?? 0));

  return (
    <section aria-labelledby="markets-heading" className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2
          id="markets-heading"
          className="text-3xl font-light tracking-[-0.03em] text-foreground md:text-[2.75rem]"
        >
          Markets
        </h2>
        <GlassControl focusRing={false} className="p-1">
          <div role="group" aria-label="Filter markets" className="flex items-center gap-0.5">
            {MARKET_TABS.map((item) => {
              const count = filterMarketRows(rows, item).length;
              const pressed = item === tab;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => setTab(item)}
                  className={cn(
                    'inline-flex h-11 min-w-11 cursor-pointer items-center gap-2 rounded-full px-3.5 text-sm transition-colors duration-200 sm:px-4',
                    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    pressed
                      ? 'bg-foreground text-primary-foreground'
                      : 'text-foreground/80 hover:text-foreground',
                  )}
                >
                  {MARKET_TAB_LABELS[item]}
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      pressed ? 'text-primary-foreground/75' : 'text-muted-foreground',
                    )}
                  >
                    {screener.isPending ? '–' : count}
                  </span>
                </button>
              );
            })}
          </div>
        </GlassControl>
      </div>

      {gaps.length > 0 ? <HeatStrip rows={gaps} onOpenAsset={onOpenAsset} /> : null}

      {screener.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4 text-sm text-muted-foreground"
        >
          Market data is unavailable right now.
          <Button
            variant="outline"
            onClick={() => void screener.refetch()}
            className="h-11 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Try again
          </Button>
        </div>
      ) : (
        <MarketTable
          rows={visible}
          loading={screener.isPending}
          tab={tab}
          onOpenAsset={onOpenAsset}
        />
      )}
    </section>
  );
}

/** Tile tint grows with the size of the gap, in three static steps. */
function tileTone(premium: number): string {
  const size = Math.abs(premium);
  if (premium < 0)
    return size >= 2 ? 'bg-negative/20' : size >= 1 ? 'bg-negative/14' : 'bg-negative/8';
  if (premium > 0)
    return size >= 2 ? 'bg-positive/20' : size >= 1 ? 'bg-positive/14' : 'bg-positive/8';
  return 'bg-foreground/6';
}

function HeatStrip({
  rows,
  onOpenAsset,
}: {
  rows: readonly MarketRow[];
  onOpenAsset: MarketsViewProps['onOpenAsset'];
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className={MICRO_LABEL}>Gap to NYSE close</p>
      <ul
        aria-label="Gap to NYSE close"
        className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-6"
      >
        {rows.map((row) => {
          const premium = row.premiumPct ?? 0;
          const Icon = premium < 0 ? ArrowDownRight : ArrowUpRight;
          return (
            <li key={row.assetId}>
              <button
                type="button"
                onClick={() => onOpenAsset(row.assetId, row.token?.mint ?? null)}
                aria-label={`${row.name}: ${formatPct(premium)} vs NYSE close`}
                className={cn(
                  'flex min-h-16 w-full cursor-pointer flex-col items-start justify-between gap-1 rounded-lg p-2.5 text-left transition-transform duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  tileTone(premium),
                )}
              >
                <span className="font-mono text-[11px] tracking-[0.08em] text-foreground/90">
                  {row.token?.symbol ?? row.symbol}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 text-sm tabular-nums',
                    premium < 0
                      ? 'text-negative'
                      : premium > 0
                        ? 'text-positive'
                        : 'text-foreground',
                  )}
                >
                  {premium !== 0 ? <Icon aria-hidden="true" className="size-3.5" /> : null}
                  {formatPct(premium)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const TH =
  'h-11 px-3 text-left align-middle font-mono whitespace-nowrap text-[11px] font-normal tracking-[0.16em] text-muted-foreground uppercase';
const TD = 'px-3 py-3 align-middle tabular-nums';

function MarketTable({
  rows,
  loading,
  tab,
  onOpenAsset,
}: {
  rows: readonly MarketRow[];
  loading: boolean;
  tab: MarketTab;
  onOpenAsset: MarketsViewProps['onOpenAsset'];
}) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full border-collapse sm:min-w-[34rem] text-sm">
        <caption className="sr-only">
          Tokenized stocks and ETFs, filter: {MARKET_TAB_LABELS[tab]}
        </caption>
        <thead className="sticky top-0 z-10 bg-background/80 backdrop-blur-md">
          <tr className="border-b border-foreground/10">
            <th scope="col" className={TH}>
              Asset
            </th>
            <th scope="col" className={cn(TH, 'hidden xl:table-cell')}>
              Token
            </th>
            <th scope="col" className={cn(TH, 'hidden text-right sm:table-cell')}>
              Price
            </th>
            <th scope="col" className={cn(TH, 'text-right')}>
              vs close
            </th>
            <th scope="col" className={cn(TH, 'hidden text-right xl:table-cell')}>
              Liquidity
            </th>
            <th scope="col" className={TH}>
              Safety
            </th>
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i} data-testid="market-skeleton" className="border-b border-foreground/6">
                  <td colSpan={6} className="px-3 py-3">
                    <Skeleton className="h-9 w-full rounded-lg" />
                  </td>
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={row.assetId}
                  onClick={() => onOpenAsset(row.assetId, row.token?.mint ?? null)}
                  className="cursor-pointer border-b border-foreground/6 transition-colors duration-150 hover:bg-foreground/5"
                >
                  <td className={TD}>
                    <div className="flex items-center gap-3">
                      <AssetTokenLogo
                        assetImage={row.image}
                        fallbackText={row.symbol || row.name}
                        issuerId={row.token?.issuerId ?? null}
                        size="sm"
                      />
                      <div className="flex min-w-0 flex-col">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenAsset(row.assetId, row.token?.mint ?? null);
                          }}
                          className="min-h-6 cursor-pointer truncate rounded-sm text-left text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {row.name}
                        </button>
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          {row.symbol}
                          {/* Phones drop the price column; the price rides under the name. */}
                          <span className="sm:hidden"> · {formatUsd(row.priceUsd)}</span>
                        </span>
                      </div>
                    </div>
                  </td>
                  <td
                    className={cn(TD, 'hidden font-mono text-xs text-foreground/90 xl:table-cell')}
                  >
                    {row.token?.symbol ?? '—'}
                  </td>
                  <td className={cn(TD, 'hidden text-right text-foreground sm:table-cell')}>
                    {formatUsd(row.priceUsd)}
                  </td>
                  <td className={cn(TD, 'text-right')}>
                    {row.premiumPct === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Premium value={row.premiumPct} suffix="" />
                    )}
                  </td>
                  <td className={cn(TD, 'hidden text-right text-foreground/90 xl:table-cell')}>
                    {formatCompactUsd(row.reserveUsd)}
                  </td>
                  <td className={TD}>
                    <SafetyCell safety={row.safety} />
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Nothing here right now.</p>
      ) : null}
    </div>
  );
}

function SafetyCell({ safety }: { safety: MarketRow['safety'] }) {
  if (safety === 'blocked') {
    return (
      <span className="inline-flex items-center gap-1.5 text-warning">
        <ShieldAlert aria-hidden="true" className="size-4" />
        Blocked
      </span>
    );
  }
  if (safety === 'clear') {
    return (
      <span className="inline-flex items-center gap-1.5 text-foreground">
        <ShieldCheck aria-hidden="true" className="size-4 text-positive" />
        Clear
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <ShieldQuestion aria-hidden="true" className="size-4" />
      At trade
    </span>
  );
}

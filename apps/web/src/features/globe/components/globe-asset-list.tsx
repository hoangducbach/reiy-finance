'use client';

import { AssetLogo } from '@/components/asset-logo';
import { Premium } from '@/components/premium';
import { Skeleton } from '@/components/ui/skeleton';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { GlobeAsset } from '../globe-data';
import { globeSafetyStatus } from '../safety';
import { SafetyStatus } from './safety-status';

export interface GlobeAssetListProps {
  assets: readonly GlobeAsset[];
  selectedId: string | null;
  pricesLoading: boolean;
  onSelect: (assetId: string) => void;
  className?: string;
}

/**
 * The globe as a table: the same assets and numbers as the pins and the HUD, in the order the
 * arrow keys visit them. The source of truth for screen readers (the canvas is aria-hidden).
 */
export function GlobeAssetList({
  assets,
  selectedId,
  pricesLoading,
  onSelect,
  className,
}: GlobeAssetListProps) {
  return (
    <table className={cn('w-full border-separate border-spacing-0 text-sm', className)}>
      <caption className="sr-only">
        Tokenized stocks by headquarters city, west to east. Choose one to show it on the globe.
      </caption>
      <thead className="sticky top-0 z-10 bg-background/95 supports-backdrop-filter:bg-background/80 supports-backdrop-filter:backdrop-blur-md">
        <tr className="font-mono text-[0.6875rem] tracking-[0.16em] text-muted-foreground uppercase">
          <th scope="col" className="w-full py-2 pr-2 pl-3 text-left font-normal">
            Stock
          </th>
          <th scope="col" className="px-2 py-2 text-right font-normal">
            Price
          </th>
          <th scope="col" className="py-2 pr-3 pl-2 text-right font-normal">
            Safety
          </th>
        </tr>
      </thead>
      <tbody>
        {assets.map((asset) => {
          const selected = asset.id === selectedId;
          return (
            <tr
              key={asset.id}
              data-selected={selected || undefined}
              className="group/row transition-colors hover:bg-popover data-selected:bg-secondary"
            >
              <th
                scope="row"
                // Takes the spare width and truncates long names, so numbers never clip on phones.
                className="w-full max-w-0 border-t border-border py-2 pr-2 pl-3 text-left font-normal"
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(asset.id)}
                  className="-my-1 flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <AssetLogo
                    src={asset.image}
                    fallbackText={asset.ticker}
                    size="sm"
                    className="shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <span className="truncate">{asset.name}</span>
                      {asset.hasCommand ? (
                        <span
                          aria-label="Live command"
                          role="img"
                          className="size-1.5 shrink-0 rounded-full bg-foreground shadow-[0_0_6px_var(--glow)]"
                        />
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {asset.location?.city ?? 'No pin'}
                    </span>
                  </span>
                </button>
              </th>
              <td className="border-t border-border px-2 py-2 text-right align-middle">
                {pricesLoading && asset.priceUsd === null ? (
                  <span className="flex flex-col items-end gap-1.5" aria-label="Loading price">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-3 w-12" />
                  </span>
                ) : asset.priceUsd === null && asset.change24hPct === null ? (
                  <span className="text-muted-foreground">
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">No price</span>
                  </span>
                ) : (
                  <span className="flex flex-col items-end">
                    <span className="font-medium text-foreground tabular-nums">
                      {formatUsd(asset.priceUsd)}
                    </span>
                    <span className="text-xs whitespace-nowrap">
                      {asset.premiumPct !== null ? (
                        <Premium value={asset.premiumPct} suffix="vs close" />
                      ) : asset.change24hPct !== null ? (
                        <Premium value={asset.change24hPct} suffix="24h" />
                      ) : null}
                    </span>
                  </span>
                )}
              </td>
              <td className="border-t border-border py-2 pr-3 pl-2 text-right align-middle text-xs">
                <SafetyStatus
                  short
                  status={globeSafetyStatus(asset.safety)}
                  className="justify-end"
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

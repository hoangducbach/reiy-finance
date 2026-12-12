'use client';

import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import { GlassControl } from '@/components/glass';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { formatTokenAmount, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useMemo } from 'react';
import { useWalletSummary, useWatchlist } from '../hooks';
import type { Holding } from '../wallet-summary';
import { MICRO_LABEL } from './command-stage';

/** Holdings listed in the panel; the asset sheet and Markets hold the rest. */
export const YOU_HOLDINGS_SHOWN = 4;

/**
 * "You": wallet value, profit and loss, and the largest holdings when a wallet is connected; a
 * one-line prompt to connect otherwise. Data from the wallet balances and PnL routes.
 */
export function YouPanel({
  headingId = 'you-heading',
  onOpenAsset,
  onShowAll,
}: {
  headingId?: string;
  /** Opens a holding's asset sheet; rows are plain text without it. */
  onOpenAsset?: (assetId: string, mint: string) => void;
  /** Opens the Holdings view with every position and Buy / Sell. */
  onShowAll?: () => void;
}) {
  const session = useWalletSession();
  const signedIn = session.status === 'signed-in' && session.address !== null;
  const wallet = useWalletSummary(signedIn ? session.address : null);
  // The watchlist is already loaded by the deck (same query): it maps a mint to its stock.
  const watchlist = useWatchlist(null);
  const assetsByMint = useMemo(() => {
    const map = new Map<string, HoldingAsset>();
    for (const asset of watchlist.data?.assets ?? []) {
      for (const token of asset.tokens) {
        map.set(token.mint, {
          assetId: asset.assetId,
          assetImage: asset.assetImage,
          issuerId: token.issuerId,
        });
      }
    }
    return map;
  }, [watchlist.data]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <h2 id={headingId} tabIndex={-1} className={cn(MICRO_LABEL, 'outline-none')}>
        You
      </h2>
      {!signedIn ? (
        <ConnectPrompt />
      ) : wallet.isPending ? (
        <div data-testid="you-skeleton" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : wallet.isError || !wallet.summary ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Your balances are unavailable right now.
        </p>
      ) : (
        <WalletSummaryView
          totalUsd={wallet.summary.totalUsd}
          unrealized={wallet.summary.unrealizedPnlUsd}
          realized={wallet.summary.realizedPnlUsd}
          holdings={wallet.summary.holdings}
          assetsByMint={assetsByMint}
          onOpenAsset={onOpenAsset}
          onShowAll={onShowAll}
        />
      )}
    </section>
  );
}

function ConnectPrompt() {
  const session = useWalletSession();
  const unavailable = session.status === 'unavailable';
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] leading-relaxed text-muted-foreground">
        Connect a wallet to see what you hold and how it is doing.
      </p>
      <GlassControl className="w-fit">
        <Button
          variant="ghost"
          disabled={unavailable || session.status === 'loading'}
          onMouseEnter={session.preload}
          onFocus={session.preload}
          onClick={() => void session.login().catch(() => {})}
          className="h-11 min-w-11 cursor-pointer rounded-full bg-transparent px-5 text-foreground hover:bg-foreground/8 focus-visible:ring-0 focus-visible:outline-none"
        >
          <Wallet aria-hidden="true" className="size-4" />
          {unavailable ? 'Wallet not configured' : 'Connect wallet'}
        </Button>
      </GlassControl>
    </div>
  );
}

interface HoldingAsset {
  assetId: string;
  assetImage: string | null;
  issuerId: string | null;
}

function WalletSummaryView({
  totalUsd,
  unrealized,
  realized,
  holdings,
  assetsByMint,
  onOpenAsset,
  onShowAll,
}: {
  totalUsd: number | null;
  unrealized: number | null;
  realized: number | null;
  holdings: Holding[];
  assetsByMint: ReadonlyMap<string, HoldingAsset>;
  onOpenAsset?: (assetId: string, mint: string) => void;
  onShowAll?: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className={MICRO_LABEL}>Value</p>
        <p className="text-4xl font-light tracking-[-0.03em] text-foreground tabular-nums">
          {formatUsd(totalUsd)}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <dt className={MICRO_LABEL}>Unrealized</dt>
          <dd>
            <SignedUsd value={unrealized} />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className={MICRO_LABEL}>Realized</dt>
          <dd>
            <SignedUsd value={realized} />
          </dd>
        </div>
      </dl>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className={MICRO_LABEL}>Holdings</p>
          {onShowAll ? (
            <button
              type="button"
              onClick={onShowAll}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-sm text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Manage all
            </button>
          ) : null}
        </div>
        {holdings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tokenized stocks yet.</p>
        ) : (
          <ul aria-label="Holdings" className="flex flex-col">
            {holdings.slice(0, YOU_HOLDINGS_SHOWN).map((holding) => {
              const asset = assetsByMint.get(holding.mint);
              const content = (
                <>
                  <AssetTokenLogo
                    assetImage={asset?.assetImage ?? null}
                    issuerId={asset?.issuerId ?? null}
                    fallbackText={holding.symbol}
                    size="sm"
                  />
                  <span className="flex min-w-0 flex-1 flex-col text-left">
                    <span className="truncate text-sm text-foreground">{holding.symbol}</span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {holding.balance ? safeAmount(holding.balance) : '—'}
                    </span>
                  </span>
                  <span className="text-sm text-foreground tabular-nums">
                    {formatUsd(holding.valueUsd)}
                  </span>
                </>
              );
              return (
                <li key={holding.mint} className="border-b border-foreground/8 last:border-b-0">
                  {asset && onOpenAsset ? (
                    <button
                      type="button"
                      onClick={() => onOpenAsset(asset.assetId, holding.mint)}
                      aria-label={`Open ${holding.symbol}`}
                      className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md py-3 transition-colors duration-200 hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex items-center gap-3 py-3">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function safeAmount(balance: string): string {
  try {
    return formatTokenAmount(balance, { maxDecimals: 4 });
  } catch {
    return '—';
  }
}

/** Signed USD with an arrow: profit green, loss red, never colour alone. */
function SignedUsd({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const up = value > 0;
  const down = value < 0;
  const Icon = down ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-lg tabular-nums',
        up && 'text-positive',
        down && 'text-negative',
        !up && !down && 'text-foreground',
      )}
    >
      {up || down ? <Icon aria-hidden="true" className="size-4" /> : null}
      {up ? '+' : ''}
      {formatUsd(value)}
    </span>
  );
}

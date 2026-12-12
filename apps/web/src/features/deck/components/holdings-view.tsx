'use client';

import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import { GlassControl } from '@/components/glass';
import { Premium } from '@/components/premium';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { formatPct, formatTokenAmount, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useWalletSummary, useWatchlist } from '../hooks';
import { buildHoldingRows, type HoldingRow } from '../holdings';
import { MICRO_LABEL } from './command-stage';
import { SafetyCell } from './markets-view';

export interface HoldingsViewProps {
  onOpenAsset: (assetId: string, mint: string) => void;
  onBuy: (row: HoldingRow) => void;
  onSell: (row: HoldingRow) => void;
}

const TH =
  'h-11 px-3 text-left align-middle font-mono whitespace-nowrap text-[11px] font-normal tracking-[0.16em] text-muted-foreground uppercase';
const TD = 'px-3 py-3 align-middle tabular-nums';
/**
 * Pinned cells: the header row sticks to the top of the table's scroll box, and the Asset and
 * actions columns stick to its left and right edges, so a wide table never hides what a row is
 * or how to trade it. Liquid-glass fill (blur over a translucent surface) so content passing
 * under reads as depth, not clutter; solid under reduced transparency.
 */
const GLASS =
  'bg-background/70 backdrop-blur-xl backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-background';
const PIN_TOP = cn('sticky top-0 z-20', GLASS);
const PIN_LEFT = cn('sticky left-0 z-10', GLASS);
const PIN_RIGHT = cn(
  'sticky right-0 z-10 shadow-[-12px_0_16px_-12px_color-mix(in_oklab,var(--background)_90%,transparent)]',
  GLASS,
);
const ROW_ACTION =
  'h-9 min-w-11 cursor-pointer px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * Holdings: the connected wallet's portfolio like an exchange's positions page. A summary of
 * value, cash and profit, then every position with its balance, live price, value, unrealized
 * PnL, gap to the NYSE close and safety, and Buy / Sell on each listed token. Data from the wallet
 * balances and PnL routes joined with the command hub's watchlist.
 */
export function HoldingsView({ onOpenAsset, onBuy, onSell }: HoldingsViewProps) {
  const session = useWalletSession();
  const signedIn = session.status === 'signed-in' && session.address !== null;
  const wallet = useWalletSummary(signedIn ? session.address : null);
  const watchlist = useWatchlist(null);
  const rows = useMemo(
    () => buildHoldingRows(wallet.summary?.holdings ?? [], watchlist.data?.assets),
    [wallet.summary, watchlist.data],
  );

  return (
    <section aria-labelledby="holdings-heading" className="flex flex-col gap-8">
      {/* Title and totals stay pinned under the site header while the positions scroll. */}
      <div
        data-testid="holdings-summary"
        className={cn(
          'sticky top-16 z-20 -mx-4 flex flex-col gap-6 rounded-b-2xl border-b border-foreground/8 px-4 pt-4 pb-5',
          GLASS,
        )}
      >
        <h2
          id="holdings-heading"
          className="text-3xl font-light tracking-[-0.03em] text-foreground md:text-[2.75rem]"
        >
          Holdings
        </h2>
        {signedIn && wallet.summary ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-5">
            <Stat label="Portfolio value" value={formatUsd(wallet.summary.totalUsd)} large />
            <Stat label="Cash (USDC)" value={formatUsd(wallet.summary.cashUsd)} />
            <Stat
              label="Unrealized"
              value={<SignedUsd value={wallet.summary.unrealizedPnlUsd} />}
            />
            <Stat label="Realized" value={<SignedUsd value={wallet.summary.realizedPnlUsd} />} />
            <Stat label="Positions" value={String(rows.length)} />
          </dl>
        ) : null}
      </div>

      {!signedIn ? (
        <ConnectPrompt />
      ) : wallet.isPending ? (
        <div data-testid="holdings-skeleton" className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      ) : wallet.isError || !wallet.summary ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Your balances are unavailable right now.
        </p>
      ) : (
        <>
          <HoldingsTable rows={rows} onOpenAsset={onOpenAsset} onBuy={onBuy} onSell={onSell} />
        </>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  large = false,
}: {
  label: string;
  value: React.ReactNode;
  large?: boolean;
}) {
  return (
    <div className={cn('flex flex-col gap-1', large && 'col-span-2 md:col-span-1')}>
      <dt className={MICRO_LABEL}>{label}</dt>
      <dd
        className={cn(
          'text-foreground tabular-nums',
          large ? 'text-4xl font-light tracking-[-0.03em]' : 'text-lg',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function HoldingsTable({
  rows,
  onOpenAsset,
  onBuy,
  onSell,
}: { rows: readonly HoldingRow[] } & HoldingsViewProps) {
  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-border p-6 text-sm text-muted-foreground">
        No tokenized stocks yet. Pick a command or a stock in Markets to buy your first one.
      </p>
    );
  }
  return (
    // Its own scroll box in both directions, so the sticky header and columns pin to it.
    <div className="relative max-h-[calc(100dvh-22rem)] min-h-48 overflow-auto rounded-xl border border-foreground/8">
      <table className="w-full border-separate border-spacing-0 text-sm sm:min-w-[44rem]">
        <caption className="sr-only">Your tokenized stock positions</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className={cn(TH, PIN_TOP, 'left-0 z-30 border-b border-foreground/10')}
            >
              Asset
            </th>
            <th
              scope="col"
              className={cn(
                TH,
                PIN_TOP,
                'border-b border-foreground/10 hidden text-right md:table-cell',
              )}
            >
              Balance
            </th>
            <th
              scope="col"
              className={cn(
                TH,
                PIN_TOP,
                'border-b border-foreground/10 hidden text-right lg:table-cell',
              )}
            >
              Price
            </th>
            <th scope="col" className={cn(TH, PIN_TOP, 'border-b border-foreground/10 text-right')}>
              Value
            </th>
            <th
              scope="col"
              className={cn(
                TH,
                PIN_TOP,
                'border-b border-foreground/10 hidden text-right sm:table-cell',
              )}
            >
              Unrealized
            </th>
            <th
              scope="col"
              className={cn(
                TH,
                PIN_TOP,
                'border-b border-foreground/10 hidden text-right xl:table-cell',
              )}
            >
              vs close
            </th>
            <th
              scope="col"
              className={cn(TH, PIN_TOP, 'border-b border-foreground/10 hidden xl:table-cell')}
            >
              Safety
            </th>
            <th
              scope="col"
              className={cn(TH, PIN_TOP, 'right-0 z-30 border-b border-foreground/10 text-right')}
            >
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.mint} className="[&>td]:border-b [&>td]:border-foreground/6">
              <td className={cn(TD, PIN_LEFT)}>
                <div className="flex items-center gap-3">
                  <AssetTokenLogo
                    assetImage={row.image}
                    fallbackText={row.symbol || row.name}
                    issuerId={row.issuerId}
                    size="sm"
                  />
                  <div className="flex min-w-0 flex-col">
                    {row.assetId ? (
                      <button
                        type="button"
                        onClick={() => onOpenAsset(row.assetId!, row.mint)}
                        className="min-h-6 cursor-pointer truncate rounded-sm text-left text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {row.name}
                      </button>
                    ) : (
                      <span className="truncate text-foreground">{row.name}</span>
                    )}
                    <span className="font-mono text-xs text-muted-foreground">
                      {row.symbol}
                      {/* Narrow screens drop the balance column; it rides under the name. */}
                      <span className="md:hidden"> · {balanceText(row.balance)}</span>
                    </span>
                  </div>
                </div>
              </td>
              <td
                className={cn(TD, 'hidden text-right font-mono text-foreground/90 md:table-cell')}
              >
                {balanceText(row.balance)}
              </td>
              <td className={cn(TD, 'hidden text-right text-foreground lg:table-cell')}>
                {formatUsd(row.priceUsd)}
              </td>
              <td className={cn(TD, 'text-right text-foreground')}>{formatUsd(row.valueUsd)}</td>
              <td className={cn(TD, 'hidden text-right sm:table-cell')}>
                <PnlCell usd={row.unrealizedPnlUsd} pct={row.unrealizedPnlPct} />
              </td>
              <td className={cn(TD, 'hidden text-right xl:table-cell')}>
                {row.premiumPct === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <Premium value={row.premiumPct} suffix="" />
                )}
              </td>
              <td className={cn(TD, 'hidden xl:table-cell')}>
                <SafetyCell safety={row.safety} />
              </td>
              <td className={cn(TD, PIN_RIGHT, 'text-right')}>
                {row.tradable ? (
                  <div className="flex justify-end gap-1.5">
                    <Button
                      variant="outline"
                      className={ROW_ACTION}
                      aria-label={`Buy ${row.symbol}`}
                      onClick={() => onBuy(row)}
                    >
                      Buy
                    </Button>
                    <Button
                      className={ROW_ACTION}
                      aria-label={`Sell ${row.symbol}`}
                      onClick={() => onSell(row)}
                    >
                      Sell
                    </Button>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {row.assetId === null
                      ? 'Not listed'
                      : row.safety === 'blocked'
                        ? 'Blocked'
                        : '—'}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function balanceText(balance: string | null): string {
  if (!balance) return '—';
  try {
    return formatTokenAmount(balance, { maxDecimals: 6 });
  } catch {
    return '—';
  }
}

/** Profit green, loss red, with an arrow and a sign: never colour alone. */
function PnlCell({ usd, pct }: { usd: number | null; pct: number | null }) {
  if (usd === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex flex-col items-end">
      <SignedUsd value={usd} compact />
      {pct !== null ? (
        <span className="font-mono text-xs text-muted-foreground">{formatPct(pct)}</span>
      ) : null}
    </span>
  );
}

function SignedUsd({ value, compact = false }: { value: number | null; compact?: boolean }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const up = value > 0;
  const down = value < 0;
  const Icon = down ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 tabular-nums',
        compact ? 'text-sm' : 'text-lg',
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

function ConnectPrompt() {
  const session = useWalletSession();
  const unavailable = session.status === 'unavailable';
  return (
    <div className="flex flex-col items-start gap-4 rounded-2xl border border-border p-6">
      <p className="text-[15px] leading-relaxed text-muted-foreground">
        Connect a wallet to see your positions, buy more and sell.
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

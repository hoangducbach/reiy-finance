'use client';

import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import { GlassControl } from '@/components/glass';
import { AssetLogo } from '@/components/asset-logo';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { formatTokenAmount, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useWalletSummary } from '../hooks';
import type { Holding } from '../wallet-summary';
import { MICRO_LABEL } from './command-stage';

/** Holdings listed in the panel; the asset sheet and Markets hold the rest. */
export const YOU_HOLDINGS_SHOWN = 4;

/**
 * "You": wallet value, profit and loss, and the largest holdings when a wallet is connected; a
 * one-line prompt to connect otherwise. Data from the wallet balances and PnL routes.
 */
export function YouPanel({ headingId = 'you-heading' }: { headingId?: string }) {
  const session = useWalletSession();
  const signedIn = session.status === 'signed-in' && session.address !== null;
  const wallet = useWalletSummary(signedIn ? session.address : null);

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

function WalletSummaryView({
  totalUsd,
  unrealized,
  realized,
  holdings,
}: {
  totalUsd: number | null;
  unrealized: number | null;
  realized: number | null;
  holdings: Holding[];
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
        <p className={MICRO_LABEL}>Holdings</p>
        {holdings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tokenized stocks yet.</p>
        ) : (
          <ul aria-label="Holdings" className="flex flex-col">
            {holdings.slice(0, YOU_HOLDINGS_SHOWN).map((holding) => (
              <li
                key={holding.mint}
                className="flex items-center gap-3 border-b border-foreground/8 py-3 last:border-b-0"
              >
                <AssetLogo src={null} fallbackText={holding.symbol} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-foreground">{holding.symbol}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {holding.balance ? safeAmount(holding.balance) : '—'}
                  </span>
                </div>
                <span className="text-sm text-foreground tabular-nums">
                  {formatUsd(holding.valueUsd)}
                </span>
              </li>
            ))}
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

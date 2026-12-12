'use client';

import { ArrowDownRight, ArrowUpRight, Fuel, Info, ShieldCheck, TriangleAlert } from 'lucide-react';
import { FROSTED_PANEL, GlassControl } from '@/components/glass';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { describeSafety, type SafetyTone } from '@/features/assets/safety-text';
import { useNow } from '@/hooks/use-now';
import { formatPct, formatTokenAmount, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { rawToDecimal, USDC_DECIMALS } from '../amount';
import type { PreparedAlternative, TradeQuote, TradeSide } from '../api';
import type { SellPnl } from '../pnl';
import { TickerText } from './ticker-text';
import { TokenCoinSlot } from './token-coin-slot';

const TONE_ICON = { blocking: TriangleAlert, ok: ShieldCheck, notice: Info } as const;
const TONE_ICON_CLASS: Record<SafetyTone, string> = {
  blocking: 'text-warning',
  ok: 'text-positive',
  notice: 'text-muted-foreground',
};

export interface TradeConfirmationProps {
  quote: TradeQuote;
  side: TradeSide;
  assetName: string;
  /** The stock's logo (https) for the coin face and the token rows; `null` shows the ticker. */
  assetImage?: string | null;
  /** Epoch ms when the quote stops being signable; `null` hides the countdown. */
  expiresAtMs: number | null;
  expired: boolean;
  /** Sells: estimated profit or loss against the average cost, when the cost is known. */
  sellPnl?: SellPnl | null;
}

/**
 * The order the user is about to sign: what they pay and get (decimal strings only, never
 * floats), why this token, what else was compared, gasless and fee, the safety status and how
 * long the price holds.
 */
export function TradeConfirmation({
  quote,
  side,
  assetName,
  assetImage = null,
  expiresAtMs,
  expired,
  sellPnl = null,
}: TradeConfirmationProps) {
  const { chosen } = quote;
  const shares = formatTokenAmount(chosen.shares);
  const usdc = formatTokenAmount(
    rawToDecimal(side === 'buy' ? quote.inAmount : quote.outAmount, USDC_DECIMALS),
    { maxDecimals: 2 },
  );

  return (
    <div className={cn('flex flex-col gap-5', expired && 'opacity-60')}>
      <div
        className={cn(
          'relative isolate overflow-hidden rounded-2xl shadow-2xl shadow-black/60',
          FROSTED_PANEL,
        )}
      >
        <TokenCoinSlot
          symbol={chosen.symbol}
          imageUrl={assetImage}
          interactive
          className="mx-auto mt-6 mb-2"
        />
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-3 p-4 pt-2">
          <dt className="text-sm text-muted-foreground">
            {side === 'buy' ? 'You pay' : 'You sell'}
          </dt>
          <dd className="text-right text-base text-foreground tabular-nums">
            {side === 'buy' ? <TickerText text={usdc} unit="USDC" /> : `${shares} ${chosen.symbol}`}
          </dd>
          <dt className="text-sm text-muted-foreground">You get about</dt>
          <dd className="flex flex-col items-end gap-0.5 text-right">
            <span className="text-2xl font-light tracking-[-0.02em] text-foreground tabular-nums">
              {side === 'buy' ? (
                <span className="inline-flex items-center gap-2">
                  {/* Decorative: the symbol follows as text. */}
                  <AssetTokenLogo
                    assetImage={assetImage}
                    fallbackText={chosen.symbol}
                    issuerId={chosen.issuerId}
                    size="sm"
                  />
                  {`${shares} ${chosen.symbol}`}
                </span>
              ) : (
                <TickerText text={usdc} unit="USDC" />
              )}
            </span>
            {side === 'buy' ? (
              <span className="text-xs text-muted-foreground">{assetName} shares</span>
            ) : null}
          </dd>
          {side === 'sell' && sellPnl ? (
            <>
              <dt className="text-sm text-muted-foreground">Est. profit / loss</dt>
              <dd className="flex flex-col items-end gap-0.5 text-right">
                <SignedPnl pnl={sellPnl} />
                <span className="text-xs text-muted-foreground">vs your average cost</span>
              </dd>
            </>
          ) : null}
        </dl>
      </div>

      {quote.explanation ? (
        <p className="text-sm leading-relaxed text-foreground">{quote.explanation}</p>
      ) : null}

      {quote.alternatives.length > 0 ? (
        <Alternatives
          alternatives={quote.alternatives}
          chosenSymbol={chosen.symbol}
          assetImage={assetImage}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-xs text-muted-foreground tabular-nums">
        {quote.gasless ? (
          <GlassControl className="ring-1 ring-positive/25 ring-inset">
            <span className="inline-flex h-7 items-center gap-1.5 px-3 tracking-[0.08em] text-positive uppercase">
              <Fuel aria-hidden="true" className="size-3.5" />0 SOL Gasless
            </span>
          </GlassControl>
        ) : (
          <span>Network fee paid in SOL</span>
        )}
        {quote.feeBps !== null ? <span>Fee {formatBps(quote.feeBps)}</span> : null}
        {quote.router ? <span>Route {quote.router}</span> : null}
        {expiresAtMs !== null ? <Countdown expiresAtMs={expiresAtMs} expired={expired} /> : null}
      </div>

      <ul aria-label="Safety" className={cn('flex flex-col gap-2 rounded-xl p-4', FROSTED_PANEL)}>
        {describeSafety(quote.safety).map((line) => {
          const Icon = TONE_ICON[line.tone];
          return (
            <li key={line.id} className="flex items-start gap-2.5 text-sm leading-relaxed">
              <Icon
                aria-hidden="true"
                className={cn('mt-0.5 size-4 shrink-0', TONE_ICON_CLASS[line.tone])}
              />
              <span
                className={line.tone === 'notice' ? 'text-muted-foreground' : 'text-foreground'}
              >
                {line.text}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Alternatives({
  alternatives,
  chosenSymbol,
  assetImage,
}: {
  alternatives: readonly PreparedAlternative[];
  chosenSymbol: string;
  assetImage: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
        Also compared
      </p>
      <ul className="flex flex-col gap-1.5">
        {alternatives.map((alternative) => (
          <li
            key={alternative.mint}
            className="flex items-center justify-between gap-3 text-sm text-muted-foreground tabular-nums"
          >
            <span className="inline-flex items-center gap-2 font-mono text-foreground">
              <AssetTokenLogo
                assetImage={assetImage}
                fallbackText={alternative.symbol}
                issuerId={alternative.issuerId}
                size="xs"
              />
              {alternative.symbol}
            </span>
            <span className="text-right">{alternativeText(alternative, chosenSymbol)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function alternativeText(alternative: PreparedAlternative, chosenSymbol: string): string {
  if (alternative.skipReason === 'ORDER_NOT_BUILDABLE') return 'No order could be built';
  if (alternative.skipReason === 'QUOTE_FAILED' || alternative.shares === null) {
    return 'Quote unavailable';
  }
  const shares = `${formatTokenAmount(alternative.shares)} ${alternative.symbol}`;
  const advantage = alternative.chosenAdvantagePct;
  return advantage !== null && advantage > 0
    ? `${shares} · ${chosenSymbol} gives ${advantage.toFixed(1)}% more`
    : shares;
}

/** Basis points as a percent: `10` → `0.10%`. */
function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** Ticks in its own leaf, so only this line re-renders every second. */
function Countdown({ expiresAtMs, expired }: { expiresAtMs: number; expired: boolean }) {
  const now = useNow(1000);
  if (expired) return <span className="text-warning">Quote expired</span>;
  const seconds = Math.max(0, Math.ceil((expiresAtMs - now) / 1000));
  const label =
    seconds >= 60
      ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : `${seconds} s`;
  return <span>Price held for {label}</span>;
}

/** Profit green, loss red, with an arrow and a sign: never colour alone. */
function SignedPnl({ pnl }: { pnl: SellPnl }) {
  const up = pnl.usd > 0.005;
  const down = pnl.usd < -0.005;
  const Icon = down ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      data-testid="sell-pnl"
      className={cn(
        'inline-flex items-center gap-1 text-base tabular-nums',
        up && 'text-positive',
        down && 'text-negative',
        !up && !down && 'text-foreground',
      )}
    >
      {up || down ? <Icon aria-hidden="true" className="size-4" /> : null}
      {up ? '+' : ''}
      {formatUsd(pnl.usd)} ({formatPct(pnl.pct)})
    </span>
  );
}

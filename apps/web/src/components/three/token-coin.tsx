'use client';

import { lazy } from 'react';
import { cn } from '@/lib/utils';
import { ThreeStage } from './three-stage';

// three/R3F stay out of every page's first load; all coins share this one chunk and one font.
const TokenCoinScene = lazy(() => import('./token-coin-scene'));

export type TokenCoinSize = 'sm' | 'md' | 'lg';

export interface TokenCoinProps {
  /** Ticker on the coin face, for example `NVDAx`. Printable ASCII. */
  symbol: string;
  size?: TokenCoinSize;
  /** One turn when it appears (the trade success state). Off under reduced motion. */
  spinOnMount?: boolean;
  /**
   * Default true: focusable, drag and arrow keys turn it. False: decoration only (aria-hidden, no
   * tab stop), for places where the ticker is already in nearby text.
   */
  interactive?: boolean;
  className?: string;
  'aria-label'?: string;
}

const BOX: Record<TokenCoinSize, string> = {
  sm: 'size-14',
  md: 'size-24',
  lg: 'size-40',
};

const TICKER_TEXT: Record<TokenCoinSize, string> = {
  sm: 'text-[0.625rem]',
  md: 'text-sm',
  lg: 'text-xl',
};

/**
 * A chrome coin with the token ticker for the trade confirmation and success states. Each coin
 * is its own small WebGL canvas; browsers cap live contexts (about 16), so show a few at most.
 */
export function TokenCoin({
  symbol,
  size = 'md',
  spinOnMount = false,
  interactive = true,
  className,
  'aria-label': ariaLabel,
}: TokenCoinProps) {
  const label = ariaLabel ?? `${symbol} token coin`;
  return (
    <ThreeStage
      className={cn('shrink-0', BOX[size], className)}
      fallback={
        <TokenCoinFallback symbol={symbol} size={size} label={interactive ? label : undefined} />
      }
      scene={(props) => (
        <TokenCoinScene
          {...props}
          symbol={symbol}
          label={label}
          spinOnMount={spinOnMount}
          interactive={interactive}
        />
      )}
    />
  );
}

export function TokenCoinFallback({
  symbol,
  size = 'md',
  label,
}: {
  symbol: string;
  size?: TokenCoinSize;
  /** Accessible name; without one the coin is decorative. */
  label?: string;
}) {
  return (
    <div
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className="flex size-full items-center justify-center rounded-full border border-border-strong bg-linear-to-b from-muted-foreground/40 via-secondary to-card p-[6%]"
    >
      <div className="flex size-full items-center justify-center rounded-full border border-border bg-linear-to-b from-secondary to-card">
        <span
          className={cn(
            'font-mono font-semibold tracking-tight text-foreground tabular-nums',
            TICKER_TEXT[size],
          )}
        >
          {symbol}
        </span>
      </div>
    </div>
  );
}

'use client';

import { FROSTED_PANEL } from '@/components/glass';
import { Button } from '@/components/ui/button';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { cn } from '@/lib/utils';
import { DEFAULT_BUY_USDC } from '../amount';
import { isTradableAsset, tradeToken, type TradeRequest } from '../api';
import { AmountForm } from './amount-form';

export interface SheetTradePanelProps {
  /** What a buy here would trade; `null` while the sheet has no token yet. */
  request: TradeRequest | null;
  /** The safety guard blocks the selected token: never offer a buy, even a disabled one. */
  blocked: boolean;
  /** The safety report has loaded (the BFF re-checks anyway, but the UI says to wait for it). */
  safetyReady: boolean;
  /** Starts the trade flow with the chosen USDC amount. */
  onReview: (request: TradeRequest, amount: string) => void;
}

/**
 * The asset sheet's trade area: a USDC amount for the selected token and "Review order", which
 * opens the trade dialog. Without wallets it stays a read-only preview.
 */
export function SheetTradePanel({ request, blocked, safetyReady, onReview }: SheetTradePanelProps) {
  const { status } = useWalletSession();
  const symbol = request ? tradeToken(request).symbol : null;
  const defaultAmount =
    request?.kind === 'command'
      ? (request.command.action.suggestedAmountUsd ?? DEFAULT_BUY_USDC)
      : DEFAULT_BUY_USDC;
  const assetId = request?.kind === 'command' ? request.command.assetId : request?.assetId;

  return (
    <section
      aria-labelledby="asset-trade-heading"
      className={cn(
        'flex flex-col gap-4 rounded-2xl p-5 shadow-2xl shadow-black/60',
        FROSTED_PANEL,
      )}
    >
      <h3 id="asset-trade-heading" className="text-base font-medium text-foreground">
        Buy{symbol ? <span className="text-muted-foreground"> · {symbol}</span> : null}
      </h3>

      {blocked ? (
        <Unavailable
          label="Trading blocked"
          note={`${symbol ?? 'This token'} cannot be traded until the issuer lifts the block.`}
        />
      ) : request === null ? (
        <Unavailable label="Buy" note="Pick a token to buy." />
      ) : assetId && !isTradableAsset(assetId) ? (
        <Unavailable
          label="Not for sale"
          note="This is a devnet demo token; it cannot be bought."
        />
      ) : status === 'unavailable' ? (
        <AmountForm
          // Remount when the token changes so the prefill follows the command.
          key={`${tradeToken(request).mint}:preview`}
          defaultAmount={defaultAmount}
          onSubmit={() => {}}
          readOnly
        >
          <Button disabled className="h-11 w-full" aria-describedby="asset-trade-note">
            Wallet not configured
          </Button>
          <p id="asset-trade-note" className="text-center text-sm text-muted-foreground">
            Sign-in is not set up on this server, so this is a preview. Prices and safety above are
            live.
          </p>
        </AmountForm>
      ) : (
        <AmountForm
          key={tradeToken(request).mint}
          defaultAmount={defaultAmount}
          onSubmit={(amount) => onReview(request, amount)}
        >
          <Button
            type="submit"
            disabled={!safetyReady || status === 'loading'}
            className="h-11 w-full cursor-pointer shadow-lg shadow-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {status === 'signed-in' ? 'Review order' : 'Sign in and review'}
          </Button>
        </AmountForm>
      )}
    </section>
  );
}

function Unavailable({ label, note }: { label: string; note: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-foreground/15 bg-background/40 p-4">
      <Button disabled className="h-11 w-full" aria-describedby="asset-trade-note">
        {label}
      </Button>
      <p id="asset-trade-note" className="text-center text-sm text-muted-foreground">
        {note}
      </p>
    </div>
  );
}

'use client';

import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { formatTokenAmount, shortAddress } from '@/lib/format';
import { solscanTxUrl, type TradeSide } from './api';
import type { TradeErrorView } from './errors';

/** Outcome toasts (design-system.md §7): success carries the transaction link. */
export function showTradeSuccess({
  side,
  shares,
  symbol,
  signature,
}: {
  side: TradeSide;
  shares: string;
  symbol: string;
  signature: string;
}): void {
  const amount = formatTokenAmount(shares);
  toast.success(side === 'buy' ? `Bought about ${amount} ${symbol}` : `Sold ${amount} ${symbol}`, {
    description: <SignatureLink signature={signature} />,
  });
}

export function showTradeFailure(view: TradeErrorView): void {
  toast.error(view.title, {
    description: view.signature ? (
      <span className="flex flex-col gap-1">
        <span>{view.message}</span>
        <SignatureLink signature={view.signature} />
      </span>
    ) : (
      view.message
    ),
  });
}

export function SignatureLink({ signature }: { signature: string }) {
  return (
    <a
      href={solscanTxUrl(signature)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-xs underline underline-offset-4 hover:text-foreground"
    >
      View {shortAddress(signature, { head: 6, tail: 6 })} on Solscan
      <ExternalLink aria-hidden="true" className="size-3" />
    </a>
  );
}

'use client';

import type { Command } from '@reiy/core';
import { XIcon } from 'lucide-react';
import { useMemo } from 'react';
import { CoinGeckoAttribution } from '@/components/coingecko-attribution';
import { SectionLabel } from '@/components/section-label';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCloseDate, formatUsdAmount } from '@/features/market/format';
import { useMediaQuery } from '@/hooks/use-media-query';
import { isBffError } from '@/lib/api';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AssetSolanaToken, TokenQuote } from '../api';
import { useAssetDetail, useLiveTokenQuotes, useTokenSafety } from '../hooks';
import { buildTokenOptions } from '../token-options';
import { SafetySummary } from './safety-summary';
import { TokenOptionList } from './token-option-list';

export interface AssetSheetProps {
  /** Open when set. */
  assetId: string | null;
  /** Requested token; falls back to the command's token, then the first Solana token. */
  mint: string | null;
  /** The feed command for this asset, for the NYSE close and the suggested action. */
  command: Command | null;
  onClose: () => void;
  onSelectMint: (mint: string) => void;
}

/** Right-side panel on desktop, bottom sheet on mobile. Focus trap and Escape come from Radix. */
export function AssetSheet({ assetId, mint, command, onClose, onSelectMint }: AssetSheetProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)', true);

  return (
    <Sheet open={assetId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={isDesktop ? 'right' : 'bottom'}
        // The stock close button is 28 px; ours below meets the 44 px touch target.
        showCloseButton={false}
        className={cn(
          'gap-0 border-border bg-popover p-0 font-sans',
          isDesktop ? 'w-full data-[side=right]:sm:max-w-lg' : 'max-h-[92dvh] rounded-t-2xl',
        )}
      >
        <SheetClose asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-3 right-3 z-10 size-11 cursor-pointer"
          >
            <XIcon aria-hidden="true" />
            <span className="sr-only">Close</span>
          </Button>
        </SheetClose>
        {assetId !== null ? (
          <AssetSheetBody
            assetId={assetId}
            mint={mint}
            command={command?.assetId === assetId ? command : null}
            onSelectMint={onSelectMint}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function AssetSheetBody({
  assetId,
  mint,
  command,
  onSelectMint,
}: {
  assetId: string;
  mint: string | null;
  command: Command | null;
  onSelectMint: (mint: string) => void;
}) {
  const detail = useAssetDetail(assetId);
  // An asset the market-data routes do not know (the devnet demo asset lives only in the feed)
  // still gets its command's token, so the sheet never dead-ends on a card the user just tapped.
  const fallback = detail.isError && command !== null;
  const tokens = useMemo(
    () => detail.data?.solanaTokens ?? (fallback && command ? [commandToken(command)] : []),
    [detail.data, fallback, command],
  );
  const mints = useMemo(() => tokens.map((token) => token.solanaMint), [tokens]);
  const quotes = useLiveTokenQuotes(mints);

  const referenceCloseUsd = command?.metrics.referenceCloseUsd ?? null;
  const closeDate = formatCloseDate(command?.metrics.referenceDate);

  const options = useMemo(
    () =>
      buildTokenOptions(
        tokens,
        withCommandQuote(quotes.data?.quotes ?? {}, command),
        referenceCloseUsd,
      ),
    [tokens, quotes.data, command, referenceCloseUsd],
  );

  const selectedMint =
    [mint, command?.token.mint].find((m): m is string => !!m && mints.includes(m)) ??
    mints[0] ??
    null;
  const selected = options.find((option) => option.mint === selectedMint) ?? null;
  const safety = useTokenSafety(selectedMint);

  const name = detail.data?.name ?? command?.assetName ?? 'Asset';
  const ticker = detail.data?.symbol?.toUpperCase() ?? null;

  return (
    <>
      <SheetHeader className="gap-3 border-b border-border px-6 pt-6 pb-5 pr-16">
        <SectionLabel>{ticker ? `${ticker} · US stock` : 'US stock'}</SectionLabel>
        <SheetTitle className="text-3xl font-light tracking-[-0.02em] text-balance">
          {name}
        </SheetTitle>
        <SheetDescription className="font-mono text-xs tabular-nums">
          {referenceCloseUsd !== null && closeDate
            ? `NYSE previous close ${formatUsd(referenceCloseUsd)} · ${closeDate}`
            : 'NYSE previous close not available'}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-10 overflow-y-auto px-6 pt-6 pb-10">
        <section aria-labelledby="asset-ways-heading" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="asset-ways-heading" className="text-base font-medium text-foreground">
              Ways to own {name} on Solana
            </h3>
            {quotes.streamStatus === 'error' ? (
              <span className="shrink-0 font-mono text-xs text-warning">Reconnecting…</span>
            ) : null}
          </div>

          {detail.isError && !fallback ? (
            <div role="alert" className="flex flex-col items-start gap-3 text-sm">
              <p className="text-muted-foreground">
                {isBffError(detail.error, 'NOT_FOUND')
                  ? 'We could not find this asset.'
                  : 'This asset could not be loaded right now.'}
              </p>
              {!isBffError(detail.error, 'NOT_FOUND') ? (
                <Button
                  variant="outline"
                  className="h-11 cursor-pointer px-4"
                  onClick={() => void detail.refetch()}
                >
                  Try again
                </Button>
              ) : null}
            </div>
          ) : detail.isPending ? (
            <div aria-busy="true" className="flex flex-col gap-2">
              <span className="sr-only">Loading tokens…</span>
              <Skeleton className="h-[76px] w-full rounded-xl" />
              <Skeleton className="h-[76px] w-full rounded-xl" />
            </div>
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">This stock has no token on Solana yet.</p>
          ) : (
            <TokenOptionList
              options={options}
              selectedMint={selectedMint}
              onSelect={onSelectMint}
              hasReference={referenceCloseUsd !== null}
            />
          )}

          {options.length > 0 ? <CoinGeckoAttribution text={quotes.data?.attribution} /> : null}
        </section>

        <SafetySummary safety={safety} symbol={selected?.symbol ?? null} />

        <TradePlaceholder
          command={command}
          symbol={selected?.symbol ?? null}
          blocked={safety.data?.canTrade === false}
        />
      </div>
    </>
  );
}

function commandToken(command: Command): AssetSolanaToken {
  return { symbol: command.token.symbol, solanaMint: command.token.mint };
}

/**
 * The command's own price and reserve fill a token the quotes route has no value for; a live or
 * REST value always wins.
 */
function withCommandQuote(
  quotes: Readonly<Record<string, TokenQuote>>,
  command: Command | null,
): Record<string, TokenQuote> {
  if (!command) return { ...quotes };
  const mint = command.token.mint;
  const quote = quotes[mint];
  return {
    ...quotes,
    [mint]: {
      priceUsd: quote?.priceUsd ?? command.metrics.priceUsd,
      reserveUsd: quote?.reserveUsd ?? command.metrics.reserveUsd,
    },
  };
}

/** Where the trade panel lands next. No fake trading: the button stays disabled. */
function TradePlaceholder({
  command,
  symbol,
  blocked,
}: {
  command: Command | null;
  symbol: string | null;
  /** The safety guard blocks this token: never offer a buy, even a disabled one. */
  blocked: boolean;
}) {
  const label = blocked ? 'Trading blocked' : tradeLabel(command, symbol);
  return (
    <section aria-labelledby="asset-trade-heading" className="flex flex-col gap-4">
      <h3 id="asset-trade-heading" className="text-base font-medium text-foreground">
        Trade
      </h3>
      <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border-strong p-4">
        <Button disabled className="h-11 w-full" aria-describedby="asset-trade-note">
          {label}
        </Button>
        <p id="asset-trade-note" className="text-center text-sm text-muted-foreground">
          {blocked
            ? `${symbol ?? 'This token'} cannot be traded until the issuer lifts the block.`
            : 'Trading arrives in the next step.'}
        </p>
      </div>
    </section>
  );
}

function tradeLabel(command: Command | null, symbol: string | null): string {
  const target = symbol ? ` ${symbol}` : '';
  if (command?.action.kind === 'sell') return `Sell half of${target || ' this token'}`;
  const amount = formatUsdAmount(command?.action.suggestedAmountUsd);
  if (command?.action.kind === 'buy' && amount) return `Buy ${amount} of${target || ' this token'}`;
  return `Buy${target}`;
}

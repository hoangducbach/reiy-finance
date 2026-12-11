'use client';

import type { Command } from '@reiy/core';
import { XIcon } from 'lucide-react';
import { useMemo } from 'react';
import { FROSTED_PANEL } from '@/components/glass';
import { SectionLabel } from '@/components/section-label';
import { TradeBackdrop } from '@/components/trade-backdrop';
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
import { pickImageUrl } from '@reiy/core';
import { formatCloseDate } from '@/features/market/format';
import type { TradeRequest } from '@/features/trade/api';
import { SheetTradePanel } from '@/features/trade/components/sheet-trade-panel';
import { useMediaQuery } from '@/hooks/use-media-query';
import { isBffError } from '@/lib/api';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ShareMenu } from '@/features/share/components/share-menu';
import type { AssetSolanaToken, TokenQuote } from '../api';
import { DEMO_ISSUER_ID, useAssetDetail, useLiveTokenQuotes, useTokenSafety } from '../hooks';
import { buildTokenOptions, type TokenOption } from '../token-options';
import { AssetTokenLogo } from './asset-token-logo';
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
  /** "Review order" in the trade area: starts the trade flow. */
  onTrade?: (request: TradeRequest, amount: string) => void;
  /**
   * Hide the sheet without closing it (the URL keeps it), while Privy's login modal is open: a
   * focus-trapped sheet would block that modal's inputs.
   */
  suspended?: boolean;
}

/** Right-side panel on desktop, bottom sheet on mobile. Focus trap and Escape come from Radix. */
export function AssetSheet({
  assetId,
  mint,
  command,
  onClose,
  onSelectMint,
  onTrade = () => {},
  suspended = false,
}: AssetSheetProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)', true);

  return (
    <Sheet open={assetId !== null && !suspended} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={isDesktop ? 'right' : 'bottom'}
        // The stock close button is 28 px; ours below meets the 44 px touch target.
        showCloseButton={false}
        // Opaque pure dark lit by TradeBackdrop (design-system.md §7, "Trading surfaces").
        className={cn(
          'isolate gap-0 overflow-hidden border-foreground/12 bg-background p-0 font-sans shadow-2xl shadow-black',
          isDesktop ? 'w-full data-[side=right]:sm:max-w-lg' : 'max-h-[92dvh] rounded-t-2xl',
        )}
      >
        <TradeBackdrop />
        <SheetClose asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-3 right-3 z-10 size-11 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
            onTrade={onTrade}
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
  onTrade,
}: {
  assetId: string;
  mint: string | null;
  command: Command | null;
  onSelectMint: (mint: string) => void;
  onTrade: (request: TradeRequest, amount: string) => void;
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
  // The command already carries the logo, so a sheet opened from the feed shows it at once.
  const assetImage = pickImageUrl(detail.data?.image) ?? command?.assetImage ?? null;

  return (
    <>
      <SheetHeader className="gap-3 rounded-t-[inherit] border-b border-foreground/8 px-6 pt-6 pb-5 pr-16">
        <SectionLabel>{ticker ? `${ticker} · US stock` : 'US stock'}</SectionLabel>
        <div className="flex items-center gap-4">
          {/* Decorative: the title next to it names the asset. */}
          <AssetTokenLogo
            assetImage={assetImage}
            fallbackText={ticker ?? name}
            size="lg"
            className="shadow-lg shadow-black"
          />
          <SheetTitle className="min-w-0 flex-1 text-3xl font-light tracking-[-0.02em] text-balance">
            {name}
          </SheetTitle>
          {selected && selected.issuerId !== DEMO_ISSUER_ID ? (
            <ShareMenu
              target={{ assetId, mint: selected.mint, assetName: name, symbol: selected.symbol }}
              className="shrink-0"
            />
          ) : null}
        </div>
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
                  className="h-11 cursor-pointer px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  onClick={() => void detail.refetch()}
                >
                  Try again
                </Button>
              ) : null}
            </div>
          ) : detail.isPending ? (
            <div aria-busy="true" className="flex flex-col gap-2">
              <span className="sr-only">Loading tokens…</span>
              {[0, 1].map((index) => (
                <div
                  key={index}
                  className={cn(
                    'flex h-[76px] flex-col justify-center gap-3 rounded-xl px-4',
                    FROSTED_PANEL,
                  )}
                >
                  <div className="flex justify-between gap-3">
                    <Skeleton className="h-4 w-28 bg-secondary motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-16 bg-secondary motion-reduce:animate-none" />
                  </div>
                  <Skeleton className="h-3 w-40 self-end bg-secondary motion-reduce:animate-none" />
                </div>
              ))}
            </div>
          ) : options.length === 0 ? (
            <p className="rounded-xl border border-dashed border-foreground/15 px-4 py-6 text-center text-sm text-muted-foreground">
              This stock has no token on Solana yet.
            </p>
          ) : (
            <TokenOptionList
              assetImage={assetImage}
              options={options}
              selectedMint={selectedMint}
              onSelect={onSelectMint}
              hasReference={referenceCloseUsd !== null}
            />
          )}
        </section>

        <SafetySummary safety={safety} symbol={selected?.symbol ?? null} />

        <SheetTradePanel
          request={tradeRequest(assetId, name, assetImage, command, selected)}
          blocked={safety.data?.canTrade === false}
          safetyReady={safety.data !== undefined}
          onReview={onTrade}
        />
      </div>
    </>
  );
}

function commandToken(command: Command): AssetSolanaToken {
  return {
    symbol: command.token.symbol,
    issuer_details: command.token.issuerId ? { id: command.token.issuerId } : undefined,
    solanaMint: command.token.mint,
  };
}

/**
 * A buy of the selected token. When it is the token of the feed's buy command, the command is
 * prepared (fresh re-check and the best-token comparison); any other token is quoted directly.
 */
function tradeRequest(
  assetId: string,
  assetName: string,
  assetImage: string | null,
  command: Command | null,
  selected: TokenOption | null,
): TradeRequest | null {
  if (selected === null) return null;
  if (command?.action.kind === 'buy' && command.token.mint === selected.mint) {
    return { kind: 'command', command };
  }
  return {
    kind: 'asset',
    assetId,
    assetName,
    assetImage,
    token: { mint: selected.mint, symbol: selected.symbol, issuerId: selected.issuerId },
  };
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

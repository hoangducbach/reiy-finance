'use client';

import { CircleCheck, LoaderCircle, TriangleAlert, XIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { FROSTED_PANEL, GlassControl } from '@/components/glass';
import { SectionLabel } from '@/components/section-label';
import { TradeBackdrop } from '@/components/trade-backdrop';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { formatTokenAmount } from '@/lib/format';
import { cn } from '@/lib/utils';
import { isHalfSell, tradeAssetImage, tradeAssetName, tradeSide, tradeToken } from '../api';
import type { TradeErrorView } from '../errors';
import { isBusy, type TradeState } from '../machine';
import { SignatureLink } from '../toasts';
import { EXPIRY_MARGIN_MS, expiryMs, type TradeFlow } from '../use-trade-flow';
import { AmountForm } from './amount-form';
import { SellAmountForm } from './sell-amount-form';
import { rawToDecimal, USDC_DECIMALS } from '../amount';
import { estimateSellPnl } from '../pnl';
import { TokenCoinSlot } from './token-coin-slot';
import { TradeConfirmation } from './trade-confirmation';

/**
 * 44 px targets with a 2 px foreground focus outline (design-system.md §9). Primary buttons are
 * white with a soft white glow, the one focal point of each step.
 */
const ACTION_BUTTON =
  'h-11 min-w-11 cursor-pointer px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[variant=default]:shadow-lg data-[variant=default]:shadow-foreground/10';

/**
 * The order step's primary action inside bright liquid glass (design-system.md §7, "Trading
 * surfaces"): transparent so the glass shows, dark text, and no ring of its own because the glass
 * draws the focus outline around it.
 */
const GLASS_ACTION_BUTTON =
  'h-11 w-full min-w-11 cursor-pointer rounded-full bg-transparent px-6 text-primary-foreground hover:bg-background/8 focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none disabled:opacity-60';

/**
 * The order review (design-system.md §7, "Dialogs/sheets"): amount, confirmation, signing and
 * the result in one focus-trapped dialog. It stays closed while the user signs in, so Privy's
 * own login modal is never trapped underneath it.
 */
export function TradeDialog({ flow }: { flow: TradeFlow }) {
  const { state } = flow;
  const open = state.status !== 'idle' && state.status !== 'login';
  // Keep the last open state on screen while the close animation runs.
  const shown = useRef<Exclude<TradeState, { status: 'idle' }> | null>(null);
  if (open) shown.current = state;
  const view = shown.current;
  const busy = isBusy(state);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && flow.close()}>
      <DialogContent
        showCloseButton={false}
        // Opaque pure dark lit by TradeBackdrop; the body scrolls inside so the light stays put.
        className="isolate gap-0 overflow-hidden rounded-3xl border border-foreground/12 bg-background p-0 font-sans shadow-2xl ring-0 shadow-black sm:max-w-md"
        // While the wallet signs or the trade is in flight, nothing may close the dialog.
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        onInteractOutside={(event) => busy && event.preventDefault()}
      >
        <TradeBackdrop rays />
        {!busy ? (
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-3 z-10 size-11 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <XIcon aria-hidden="true" />
              <span className="sr-only">Close</span>
            </Button>
          </DialogClose>
        ) : null}
        <div className="flex max-h-[92dvh] flex-col gap-6 overflow-y-auto p-6">
          {view ? <TradeDialogBody state={view} flow={flow} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TradeDialogBody({
  state,
  flow,
}: {
  state: Exclude<TradeState, { status: 'idle' }>;
  flow: TradeFlow;
}) {
  const side = tradeSide(state.request);
  const token = tradeToken(state.request);
  const assetName = tradeAssetName(state.request);
  const assetImage = tradeAssetImage(state.request);
  const label = `${side === 'buy' ? 'Buy' : 'Sell'} · ${assetName}`;
  const halfSell = isHalfSell(state.request);
  const sellTitle = (symbol: string) =>
    halfSell ? `Sell half of your ${symbol}` : `Sell ${symbol}`;
  const amountFooter = (
    <Footer>
      <Button variant="outline" className={ACTION_BUTTON} onClick={flow.close}>
        Cancel
      </Button>
      <Button type="submit" className={ACTION_BUTTON}>
        Review order
      </Button>
    </Footer>
  );

  switch (state.status) {
    case 'login':
    case 'amount':
      if (side === 'sell') {
        return (
          <>
            <Header
              label={label}
              title="How much to sell?"
              logo={
                <AssetTokenLogo
                  assetImage={assetImage}
                  fallbackText={token.symbol}
                  issuerId={token.issuerId}
                  size="md"
                />
              }
              description={`You sell ${token.symbol} and receive USDC. The token is checked before you sign.`}
            />
            <SellAmountForm
              balance={state.request.kind === 'asset' ? (state.request.balance ?? null) : null}
              symbol={token.symbol}
              defaultAmount={state.amount ?? ''}
              onSubmit={flow.submitAmount}
            >
              {amountFooter}
            </SellAmountForm>
          </>
        );
      }
      return (
        <>
          <Header
            label={label}
            title="How much to spend?"
            logo={
              <AssetTokenLogo
                assetImage={assetImage}
                fallbackText={token.symbol}
                issuerId={token.issuerId}
                size="md"
              />
            }
            description={
              state.request.kind === 'command'
                ? `Reiy compares the ${assetName} tokens on Solana and picks the one that gives you the most shares.`
                : `You pay in USDC and receive ${token.symbol}.`
            }
          />
          <AmountForm defaultAmount={state.amount ?? ''} onSubmit={flow.submitAmount}>
            {amountFooter}
          </AmountForm>
        </>
      );

    case 'preparing':
      return (
        <>
          <Header
            label={label}
            title={side === 'buy' ? `Buy ${assetName}` : sellTitle(token.symbol)}
            description="Checking prices and token safety…"
          />
          <div aria-busy="true" className="flex flex-col gap-3">
            <div className={cn('flex flex-col items-center gap-4 rounded-2xl p-4', FROSTED_PANEL)}>
              <Skeleton className="size-16 rounded-full bg-border motion-reduce:animate-none" />
              <Skeleton className="h-4 w-full bg-border motion-reduce:animate-none" />
              <Skeleton className="h-7 w-2/3 self-end bg-border motion-reduce:animate-none" />
            </div>
            <Skeleton className="h-4 w-3/4 bg-secondary motion-reduce:animate-none" />
            <Skeleton className="h-4 w-1/2 bg-secondary motion-reduce:animate-none" />
          </div>
          <Footer>
            <Button disabled className={ACTION_BUTTON} aria-busy="true">
              <Spinner />
              Preparing…
            </Button>
          </Footer>
        </>
      );

    case 'confirming':
    case 'expired':
    case 'signing':
    case 'executing': {
      const { quote } = state;
      const expireAt = expiryMs(quote.expireAt);
      return (
        <>
          <Header
            label={label}
            title={side === 'buy' ? `Buy ${quote.chosen.symbol}` : sellTitle(quote.chosen.symbol)}
            description={
              side === 'buy'
                ? 'Review the order, then sign it in your wallet.'
                : halfSell
                  ? 'You sell half of this position for USDC. Review, then sign in your wallet.'
                  : 'You sell for USDC. Review, then sign in your wallet.'
            }
          />
          <TradeConfirmation
            quote={quote}
            side={side}
            assetName={assetName}
            assetImage={assetImage}
            expiresAtMs={expireAt === null ? null : expireAt - EXPIRY_MARGIN_MS}
            expired={state.status === 'expired'}
            sellPnl={
              side === 'sell' && state.request.kind === 'asset'
                ? estimateSellPnl({
                    proceedsUsd: Number(rawToDecimal(quote.outAmount, USDC_DECIMALS)),
                    soldShares: quote.chosen.shares,
                    balance: state.request.balance,
                    costBasisUsd: state.request.costBasisUsd,
                  })
                : null
            }
          />
          {state.status === 'confirming' && state.notice ? <Notice view={state.notice} /> : null}
          {state.status === 'expired' ? (
            <p role="status" className="text-sm text-warning">
              This price is no longer held. Get a new quote to see the current one.
            </p>
          ) : null}
          <Footer>
            {state.status === 'confirming' || state.status === 'expired' ? (
              !halfSell ? (
                <Button variant="outline" className={ACTION_BUTTON} onClick={flow.editAmount}>
                  Change amount
                </Button>
              ) : (
                <Button variant="outline" className={ACTION_BUTTON} onClick={flow.close}>
                  Cancel
                </Button>
              )
            ) : null}
            {/* One glass element across confirm, sign and send, so the action never jumps. */}
            <GlassControl tone="bright" className="w-full sm:w-auto">
              {state.status === 'confirming' ? (
                <Button className={GLASS_ACTION_BUTTON} onClick={flow.sign}>
                  Confirm and sign
                </Button>
              ) : state.status === 'expired' ? (
                <Button className={GLASS_ACTION_BUTTON} onClick={flow.refresh}>
                  Get a new quote
                </Button>
              ) : (
                <Button disabled className={GLASS_ACTION_BUTTON} aria-busy="true">
                  <Spinner />
                  {state.status === 'signing' ? 'Waiting for your wallet…' : 'Sending…'}
                </Button>
              )}
            </GlassControl>
          </Footer>
        </>
      );
    }

    case 'done':
      return (
        <>
          <div className="flex flex-col items-center gap-3">
            <TokenCoinSlot
              symbol={state.quote.chosen.symbol}
              imageUrl={assetImage}
              spinOnMount
              glint
              className="my-4"
            />
            <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-positive/25 bg-positive/12 px-2.5 font-mono text-[11px] tracking-[0.12em] text-positive uppercase">
              <CircleCheck aria-hidden="true" className="size-3.5" />
              Confirmed on Solana
            </span>
          </div>
          <Header
            label={label}
            title={side === 'buy' ? 'Order filled' : 'Sale filled'}
            description={
              side === 'buy'
                ? `You bought about ${formatTokenAmount(state.quote.chosen.shares)} ${state.quote.chosen.symbol}.`
                : `You sold ${formatTokenAmount(state.quote.chosen.shares)} ${state.quote.chosen.symbol}.`
            }
          />
          <SignatureLink signature={state.signature} />
          <Footer>
            <Button className={ACTION_BUTTON} onClick={flow.close}>
              Done
            </Button>
          </Footer>
        </>
      );

    case 'failed':
    case 'stale': {
      const { error } = state;
      return (
        <>
          <Header label={label} title={error.title} description={error.message} />
          {state.status === 'stale' && error.current ? (
            <div className={cn('flex flex-col gap-1.5 rounded-xl p-4', FROSTED_PANEL)}>
              <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
                Now
              </p>
              <p className="text-base text-foreground">{error.current.title}</p>
            </div>
          ) : null}
          {error.signature ? <SignatureLink signature={error.signature} /> : null}
          <Footer>
            <Button variant="outline" className={ACTION_BUTTON} onClick={flow.close}>
              Close
            </Button>
            <ErrorAction error={error} flow={flow} canEditAmount={!halfSell} />
          </Footer>
        </>
      );
    }
  }
}

function ErrorAction({
  error,
  flow,
  canEditAmount,
}: {
  error: TradeErrorView;
  flow: TradeFlow;
  canEditAmount: boolean;
}) {
  switch (error.action) {
    case 'see-commands':
      return (
        <Button className={ACTION_BUTTON} onClick={flow.seeCommands}>
          See current commands
        </Button>
      );
    case 'edit-amount':
      return canEditAmount ? (
        <Button className={ACTION_BUTTON} onClick={flow.editAmount}>
          Change amount
        </Button>
      ) : null;
    case 'retry':
      return (
        <Button className={ACTION_BUTTON} onClick={flow.refresh}>
          {error.code === 'EXECUTE_FAILED' ? 'Get a new quote' : 'Try again'}
        </Button>
      );
    case 'none':
      return null;
  }
}

function Header({
  label,
  title,
  description,
  logo,
}: {
  label: string;
  title: string;
  description: string;
  /** Decorative logo before the title; the label above already names the asset. */
  logo?: ReactNode;
}) {
  const heading = (
    <DialogTitle className="text-2xl leading-tight font-light tracking-[-0.02em] text-balance">
      {title}
    </DialogTitle>
  );
  return (
    <DialogHeader className="gap-3 pr-10">
      <SectionLabel>{label}</SectionLabel>
      {logo ? (
        <div className="flex items-center gap-3">
          {logo}
          {heading}
        </div>
      ) : (
        heading
      )}
      <DialogDescription className="text-sm leading-relaxed">{description}</DialogDescription>
    </DialogHeader>
  );
}

function Notice({ view }: { view: TradeErrorView }) {
  return (
    <p role="status" className="flex items-start gap-2 text-sm text-muted-foreground">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>
        <span className="text-foreground">{view.title}.</span> {view.message}
      </span>
    </p>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

function Spinner() {
  return <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />;
}

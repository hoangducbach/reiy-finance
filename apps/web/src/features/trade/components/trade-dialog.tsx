'use client';

import { CircleCheck, LoaderCircle, TriangleAlert, XIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { SectionLabel } from '@/components/section-label';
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
import { tradeAssetImage, tradeAssetName, tradeSide, tradeToken } from '../api';
import type { TradeErrorView } from '../errors';
import { isBusy, type TradeState } from '../machine';
import { SignatureLink } from '../toasts';
import { EXPIRY_MARGIN_MS, expiryMs, type TradeFlow } from '../use-trade-flow';
import { AmountForm } from './amount-form';
import { TokenCoinSlot } from './token-coin-slot';
import { TradeConfirmation } from './trade-confirmation';

/**
 * 44 px targets with a 2 px foreground focus outline (design-system.md §9). Primary buttons are
 * white with a soft white glow, the one focal point of each step.
 */
const ACTION_BUTTON =
  'h-11 min-w-11 cursor-pointer px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[variant=default]:shadow-lg data-[variant=default]:shadow-foreground/10';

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
        // Glass: 95% popover keeps muted text ≥ 4.5:1 over anything behind it, even a white button.
        className="max-h-[92dvh] gap-6 overflow-y-auto rounded-2xl border border-border-strong bg-popover bg-linear-to-b from-foreground/2 via-transparent to-transparent p-6 font-sans shadow-2xl ring-0 shadow-black supports-backdrop-filter:bg-popover/95 supports-backdrop-filter:backdrop-blur-2xl sm:max-w-md"
        // While the wallet signs or the trade is in flight, nothing may close the dialog.
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        onInteractOutside={(event) => busy && event.preventDefault()}
      >
        {!busy ? (
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-3 right-3 size-11 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <XIcon aria-hidden="true" />
              <span className="sr-only">Close</span>
            </Button>
          </DialogClose>
        ) : null}
        {view ? <TradeDialogBody state={view} flow={flow} /> : null}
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

  switch (state.status) {
    case 'login':
    case 'amount':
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
            <Footer>
              <Button variant="outline" className={ACTION_BUTTON} onClick={flow.close}>
                Cancel
              </Button>
              <Button type="submit" className={ACTION_BUTTON}>
                Review order
              </Button>
            </Footer>
          </AmountForm>
        </>
      );

    case 'preparing':
      return (
        <>
          <Header
            label={label}
            title={side === 'buy' ? `Buy ${assetName}` : `Sell half of your ${token.symbol}`}
            description="Checking prices and token safety…"
          />
          <div aria-busy="true" className="flex flex-col gap-3">
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-linear-to-b from-secondary to-card p-4">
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
            title={
              side === 'buy'
                ? `Buy ${quote.chosen.symbol}`
                : `Sell half of your ${quote.chosen.symbol}`
            }
            description={
              side === 'buy'
                ? 'Review the order, then sign it in your wallet.'
                : 'You sell half of this position for USDC. Review, then sign in your wallet.'
            }
          />
          <TradeConfirmation
            quote={quote}
            side={side}
            assetName={assetName}
            assetImage={assetImage}
            expiresAtMs={expireAt === null ? null : expireAt - EXPIRY_MARGIN_MS}
            expired={state.status === 'expired'}
          />
          {state.status === 'confirming' && state.notice ? <Notice view={state.notice} /> : null}
          {state.status === 'expired' ? (
            <p role="status" className="text-sm text-warning">
              This price is no longer held. Get a new quote to see the current one.
            </p>
          ) : null}
          <Footer>
            {state.status === 'confirming' || state.status === 'expired' ? (
              side === 'buy' ? (
                <Button variant="outline" className={ACTION_BUTTON} onClick={flow.editAmount}>
                  Change amount
                </Button>
              ) : (
                <Button variant="outline" className={ACTION_BUTTON} onClick={flow.close}>
                  Cancel
                </Button>
              )
            ) : null}
            {state.status === 'confirming' ? (
              <Button className={ACTION_BUTTON} onClick={flow.sign}>
                Confirm and sign
              </Button>
            ) : state.status === 'expired' ? (
              <Button className={ACTION_BUTTON} onClick={flow.refresh}>
                Get a new quote
              </Button>
            ) : (
              <Button disabled className={ACTION_BUTTON} aria-busy="true">
                <Spinner />
                {state.status === 'signing' ? 'Waiting for your wallet…' : 'Sending…'}
              </Button>
            )}
          </Footer>
        </>
      );
    }

    case 'done':
      return (
        <>
          <div className="flex flex-col items-center gap-3">
            <TokenCoinSlot symbol={state.quote.chosen.symbol} imageUrl={assetImage} spinOnMount />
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
            <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-linear-to-b from-secondary to-card p-4">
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
            <ErrorAction error={error} flow={flow} side={side} />
          </Footer>
        </>
      );
    }
  }
}

function ErrorAction({
  error,
  flow,
  side,
}: {
  error: TradeErrorView;
  flow: TradeFlow;
  side: 'buy' | 'sell';
}) {
  switch (error.action) {
    case 'see-commands':
      return (
        <Button className={ACTION_BUTTON} onClick={flow.seeCommands}>
          See current commands
        </Button>
      );
    case 'edit-amount':
      return side === 'buy' ? (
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

'use client';

import type { Command, MarketSessionState } from '@reiy/core';
import { Radar, RefreshCw } from 'lucide-react';
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  MotionConfig,
  useIsPresent,
  useReducedMotion,
} from 'motion/react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CoinGeckoAttribution } from '@/components/coingecko-attribution';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { TradeBackdrop } from '@/components/trade-backdrop';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { AssetSheet } from '@/features/assets/components/asset-sheet';
import { useAssetSheetParams } from '@/features/assets/hooks';
import { FeedStatus } from '@/features/commands/components/feed-status';
import { useCommandFeed, type UseCommandFeedOptions } from '@/features/commands/hooks';
import { isTradableAsset, type TradeRequest } from '@/features/trade/api';
import { TradeDialog } from '@/features/trade/components/trade-dialog';
import { costBasisOf } from '@/features/trade/pnl';
import { useTradeFlow } from '@/features/trade/use-trade-flow';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { cn } from '@/lib/utils';
import { useDeckKeyboard, useDeckView, useMarketRows, useWalletSummary } from '../hooks';
import { resolveSelection, stepSelection } from '../selection';
import { DECK_VIEW_LABELS } from '../view';
import { CommandQueue, LAYOUT_SPRING } from './command-queue';
import { CommandStage, MICRO_LABEL } from './command-stage';
import { DECK_STAGE_ID, DeckModeSwitch } from './deck-mode-switch';
import { DeckDock, DeckRail, type RailItem } from './deck-rail';
import { GlassPanel } from './glass-panel';
import { HoldingsView } from './holdings-view';
import { MarketsView } from './markets-view';
import type { HoldingRow } from '../holdings';
import { YouPanel } from './you-panel';

// three/R3F and the map data stay out of the deck's first load: the globe arrives on demand.
const GlobeView = dynamic(() => import('@/features/globe/globe-view').then((m) => m.GlobeView), {
  ssr: false,
  loading: () => <GlobeSkeleton />,
});

/** Same as `GLOBE_PANEL_ATTR` in the globe view, kept here so the globe stays out of this chunk. */
const GLOBE_PANEL = { 'data-globe-panel': '' } as const;

type QueueFilter = 'all' | 'alerts';

export type CommandDeckProps = UseCommandFeedOptions;

/**
 * The Command Deck (`/app`): a rail of sections, the selected command as the stage, the queue of
 * the others, and "You". Markets and Globe swap the stage. Live data comes from the Command Feed
 * stream; actions reuse the feed's asset sheet and trade flow. Reads the URL, so render it
 * inside `<Suspense>`.
 */
export function CommandDeck({ createEventSource }: CommandDeckProps = {}) {
  const session = useWalletSession();
  const feed = useCommandFeed(session.address, { createEventSource });
  const [view, setView] = useDeckView();
  const sheet = useAssetSheetParams();
  const market = useMarketRows(feed.commands, feed.lastEventAt);
  const signedIn = session.status === 'signed-in' && session.address !== null;
  const wallet = useWalletSummary(signedIn ? session.address : null);

  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [youOpen, setYouOpen] = useState(false);
  const lastIndex = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);

  const pool = useMemo(
    () =>
      filter === 'alerts'
        ? feed.commands.filter((command) => command.severity === 'warning')
        : feed.commands,
    [feed.commands, filter],
  );
  const selected = resolveSelection(pool, selectedId, lastIndex.current);
  const selectedIndex = selected ? pool.indexOf(selected) : -1;
  useEffect(() => {
    if (selectedIndex >= 0) lastIndex.current = selectedIndex;
  }, [selectedIndex]);
  const queue = pool.filter((command) => command !== selected);

  const trade = useTradeFlow({
    onSeeCommands: () => {
      if (sheet.assetId !== null) sheet.close();
      setView('commands');
    },
  });
  const { start } = trade;
  const { open } = sheet;

  const select = useCallback(
    (command: Command) => {
      setSelectedId(command.id);
      const index = pool.indexOf(command);
      // Polite and only on a change of selection: price ticks never speak.
      setAnnouncement(`${command.title}. ${index + 1} of ${pool.length}.`);
    },
    [pool],
  );

  const onWhy = useCallback(
    (command: Command) => open(command.assetId, command.token.mint),
    [open],
  );

  // Same rule as the feed: buy and sell start the trade; without wallets (or for "view"
  // commands and the devnet demo) the asset sheet explains, with a read-only trade preview.
  const onAction = useCallback(
    (command: Command) => {
      const tradable = command.action.kind !== 'view' && isTradableAsset(command.assetId);
      if (tradable && start({ kind: 'command', command })) return;
      open(command.assetId, command.token.mint);
    },
    [open, start],
  );

  const onTrade = useCallback(
    (request: TradeRequest, amount: string) => {
      start(request, { amount, review: true });
    },
    [start],
  );

  const openAsset = useCallback(
    (assetId: string, mint: string | null) => {
      const command = feed.commands.find((item) => item.assetId === assetId);
      open(assetId, mint ?? command?.token.mint ?? null);
    },
    [feed.commands, open],
  );

  useDeckKeyboard(view === 'commands' && sheet.assetId === null && trade.state.status === 'idle', {
    next: () => {
      const next = stepSelection(pool, selected?.id ?? null, 1);
      if (next && next !== selected) select(next);
    },
    previous: () => {
      const previous = stepSelection(pool, selected?.id ?? null, -1);
      if (previous && previous !== selected) select(previous);
    },
    act: () => {
      if (!selected) return;
      if (selected.action.kind === 'view') onWhy(selected);
      else onAction(selected);
    },
    buy: () => {
      if (selected?.action.kind === 'buy') onAction(selected);
    },
  });

  const showHoldings = useCallback(() => {
    setYouOpen(false);
    setView('holdings');
  }, [setView]);
  // Buy more starts at the amount step; Sell asks how many tokens, up to the held balance.
  const tradeHolding = useCallback(
    (row: HoldingRow, side: 'buy' | 'sell') => {
      if (row.assetId === null) return;
      const request: TradeRequest = {
        kind: 'asset',
        side,
        balance: side === 'sell' ? row.balance : null,
        costBasisUsd: side === 'sell' ? costBasisOf(row.valueUsd, row.unrealizedPnlUsd) : null,
        assetId: row.assetId,
        assetName: row.name,
        assetImage: row.image,
        token: { mint: row.mint, symbol: row.symbol, issuerId: row.issuerId },
      };
      if (!start(request)) open(row.assetId, row.mint);
    },
    [open, start],
  );
  const buyHolding = useCallback((row: HoldingRow) => tradeHolding(row, 'buy'), [tradeHolding]);
  const sellHolding = useCallback((row: HoldingRow) => tradeHolding(row, 'sell'), [tradeHolding]);
  const openHolding = useCallback(
    (assetId: string, mint: string) => {
      setYouOpen(false);
      openAsset(assetId, mint);
    },
    [openAsset],
  );

  const alerts = feed.commands.filter((command) => command.severity === 'warning').length;
  const counts: Record<RailItem, number | null> = {
    commands: feed.loaded ? feed.commands.length : null,
    watchlist: market.isPending || market.isError ? null : market.rows.length,
    holdings: wallet.summary ? wallet.summary.holdings.length : null,
    alerts: feed.loaded ? alerts : null,
  };
  const activeRail: RailItem | null =
    view === 'markets'
      ? 'watchlist'
      : view === 'holdings'
        ? 'holdings'
        : view === 'commands'
          ? filter === 'alerts'
            ? 'alerts'
            : 'commands'
          : null;

  const onRail = (item: RailItem) => {
    switch (item) {
      case 'commands':
        setFilter('all');
        setView('commands');
        stageRef.current?.scrollIntoView?.({ block: 'start' });
        return;
      case 'alerts':
        setFilter('alerts');
        setSelectedId(null);
        setView('commands');
        stageRef.current?.scrollIntoView?.({ block: 'start' });
        return;
      case 'watchlist':
        setView('markets');
        return;
      case 'holdings':
        setView('holdings');
        stageRef.current?.scrollIntoView?.({ block: 'start' });
        return;
    }
  };

  const sheetCommand =
    feed.commands.find(
      (command) => command.assetId === sheet.assetId && command.token.mint === sheet.mint,
    ) ??
    feed.commands.find((command) => command.assetId === sheet.assetId) ??
    null;

  const immersive = view === 'globe';
  // An empty feed carries no session; the watchlist read says it too.
  const marketSession = feed.commands[0]?.metrics.session ?? market.session;

  const status = (
    <FeedStatus
      session={marketSession}
      connection={feed.connection}
      lastEventAt={feed.lastEventAt}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-deck-layout={immersive ? 'immersive' : 'columns'}
        className={cn(
          'relative isolate flex min-h-dvh flex-col font-sans',
          // Globe mode on desktop: one screen, the globe behind floating glass panels.
          immersive && 'lg:h-dvh lg:overflow-hidden',
        )}
      >
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
          <TradeBackdrop />
        </div>
        <a
          href="#deck-main"
          className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to main content
        </a>

        <SiteHeader wide fullBleed={immersive}>
          <DeckModeSwitch
            view={view}
            onChange={setView}
            idPrefix="deck-tab"
            className="hidden lg:block"
          />
        </SiteHeader>

        <div
          className={cn(
            'mx-auto w-full max-w-[1440px] flex-1 px-5 pt-16 md:px-8',
            !immersive &&
              'lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)_17rem] lg:gap-10 xl:grid-cols-[14rem_minmax(0,1fr)_19rem] xl:gap-16',
          )}
        >
          {immersive ? (
            // The rail and "You" float at the left edge as liquid glass; the space between and
            // below them stays the globe's, for dragging.
            <div className="pointer-events-none fixed top-20 bottom-16 left-5 z-20 hidden w-64 flex-col gap-3 lg:flex">
              <GlassPanel
                {...GLOBE_PANEL}
                className="pointer-events-auto shrink-0"
                bodyClassName="p-3"
              >
                <DeckRail counts={counts} active={activeRail} onSelect={onRail}>
                  <div className="-mt-4 px-1">{status}</div>
                </DeckRail>
              </GlassPanel>
              <GlassPanel
                {...GLOBE_PANEL}
                className="pointer-events-auto min-h-0 shrink"
                bodyClassName="overflow-y-auto p-4"
              >
                <aside aria-label="You">
                  <YouPanel onOpenAsset={openHolding} onShowAll={showHoldings} />
                </aside>
              </GlassPanel>
            </div>
          ) : (
            <div className="sticky top-16 hidden h-[calc(100dvh-4rem)] py-10 lg:block">
              <DeckRail counts={counts} active={activeRail} onSelect={onRail}>
                <div className="mt-auto flex flex-col gap-5">
                  {status}
                  <KeyHints />
                </div>
              </DeckRail>
            </div>
          )}

          <main
            id="deck-main"
            tabIndex={-1}
            className={cn(
              'min-w-0 pt-6 pb-36 outline-none lg:pt-10 lg:pb-20',
              immersive && 'lg:p-0',
            )}
          >
            <h1 className="sr-only">Command Deck</h1>
            <div className="mb-8 flex flex-col gap-4 lg:hidden">
              <DeckModeSwitch
                view={view}
                onChange={setView}
                idPrefix="deck-tab-m"
                className="w-fit"
              />
              {status}
            </div>
            <div
              ref={stageRef}
              id={DECK_STAGE_ID}
              role="tabpanel"
              aria-label={DECK_VIEW_LABELS[view]}
              className="scroll-mt-24"
            >
              {view === 'commands' ? (
                <CommandsView
                  feed={feed}
                  session={marketSession}
                  filter={filter}
                  selected={selected}
                  queue={queue}
                  onSelect={select}
                  onAction={onAction}
                  onWhy={onWhy}
                  onShowAll={() => setFilter('all')}
                />
              ) : view === 'markets' ? (
                <MarketsView market={market} onOpenAsset={openAsset} />
              ) : view === 'holdings' ? (
                <HoldingsView onOpenAsset={openAsset} onBuy={buyHolding} onSell={sellHolding} />
              ) : (
                // Shares the deck's Command Feed connection instead of opening a second one.
                <GlobeView
                  commands={feed.commands}
                  lastFeedEventAt={feed.lastEventAt}
                  onSelectAsset={(assetId) => openAsset(assetId, null)}
                />
              )}
            </div>
          </main>

          {immersive ? null : (
            <aside
              aria-label="You"
              className="sticky top-16 hidden h-[calc(100dvh-4rem)] overflow-y-auto py-10 lg:block"
            >
              <YouPanel onOpenAsset={openHolding} onShowAll={showHoldings} />
            </aside>
          )}
        </div>

        <div className={cn('pb-28 lg:pb-0', immersive && 'lg:hidden')}>
          <SiteFooter />
        </div>
        {immersive ? (
          // The page does not scroll in Globe mode on desktop: the footer (and the attribution it
          // carries, AGENTS.md invariant 6) is a glass strip in the bottom-right corner.
          <footer {...GLOBE_PANEL} className="fixed right-5 bottom-3 z-20 hidden lg:block">
            <GlassPanel
              radius={999}
              bodyClassName="flex-row flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2"
            >
              <CoinGeckoAttribution />
              <p className="text-xs text-muted-foreground">
                Not available to US persons. Prices can move before you sign.
              </p>
            </GlassPanel>
          </footer>
        ) : null}

        <div className="lg:hidden">
          <DeckDock counts={counts} active={activeRail} onSelect={onRail} />
        </div>

        <Sheet open={youOpen} onOpenChange={setYouOpen}>
          <SheetContent
            side="bottom"
            className="isolate max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl border-foreground/12 bg-background p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] font-sans"
          >
            <TradeBackdrop />
            <SheetTitle className="sr-only">You</SheetTitle>
            <SheetDescription className="sr-only">
              Your wallet value, profit and holdings.
            </SheetDescription>
            <YouPanel
              headingId="you-sheet-heading"
              onOpenAsset={openHolding}
              onShowAll={showHoldings}
            />
          </SheetContent>
        </Sheet>

        <AssetSheet
          assetId={sheet.assetId}
          mint={sheet.mint}
          command={sheetCommand}
          onClose={sheet.close}
          onSelectMint={sheet.selectMint}
          onTrade={onTrade}
          suspended={trade.state.status === 'login'}
        />
        <TradeDialog flow={trade} />

        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
      </div>
    </MotionConfig>
  );
}

interface CommandsViewProps {
  feed: ReturnType<typeof useCommandFeed>;
  session: MarketSessionState | null;
  filter: QueueFilter;
  selected: Command | null;
  queue: readonly Command[];
  onSelect: (command: Command) => void;
  onAction: (command: Command) => void;
  onWhy: (command: Command) => void;
  onShowAll: () => void;
}

function CommandsView({
  feed,
  session,
  filter,
  selected,
  queue,
  onSelect,
  onAction,
  onWhy,
  onShowAll,
}: CommandsViewProps) {
  if (feed.connection === 'failed') {
    return (
      <div role="alert" className="flex flex-col items-start gap-4 py-10">
        <h2 className="text-2xl font-light tracking-[-0.02em] text-foreground">
          The feed could not start.
        </h2>
        <p className="text-muted-foreground">Live market data is unavailable right now.</p>
        <Button
          variant="outline"
          onClick={feed.retry}
          className="h-11 cursor-pointer rounded-full px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          Try again
        </Button>
      </div>
    );
  }
  if (!feed.loaded) return <StageSkeleton />;
  if (!selected) {
    // Buy commands compare with the NYSE previous close, so they only run while the market is
    // closed (spec §8.3). An empty feed in the regular session is expected, and says why.
    const marketOpen = filter === 'all' && session === 'REGULAR';
    return (
      <div className="flex flex-col items-start gap-4 py-16">
        <Radar aria-hidden="true" className="size-6 text-muted-foreground" />
        <h2 className="text-3xl font-light tracking-[-0.03em] text-balance text-foreground">
          {filter === 'alerts'
            ? 'No alerts. Every watched token can trade.'
            : marketOpen
              ? 'Nothing to act on while the US market is open.'
              : 'Nothing to act on — markets are calm.'}
        </h2>
        {marketOpen ? (
          <p className="max-w-prose text-muted-foreground">
            Buy commands appear when the US market is closed. Safety alerts appear at any time.
          </p>
        ) : null}
        {filter === 'alerts' ? (
          <Button
            variant="outline"
            onClick={onShowAll}
            className="h-11 cursor-pointer rounded-full px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Show all commands
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <LayoutGroup>
      <div className="flex flex-col gap-14">
        {feed.connection === 'reconnecting' ? (
          <p role="status" className="flex items-center gap-2 text-sm text-warning">
            <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
            Reconnecting… these numbers may be out of date.
          </p>
        ) : null}
        <AnimatePresence mode="popLayout" initial={false}>
          <StageFrame key={selected.id} commandId={selected.id}>
            <CommandStage command={selected} onAction={onAction} onWhy={onWhy} />
          </StageFrame>
        </AnimatePresence>
        {queue.length > 0 ? (
          <motion.section
            layout
            transition={LAYOUT_SPRING}
            aria-labelledby="queue-heading"
            className="flex flex-col gap-3"
          >
            <h2 id="queue-heading" className={MICRO_LABEL}>
              Up next <span className="ml-1 tabular-nums">{queue.length}</span>
            </h2>
            <CommandQueue commands={queue} onSelect={onSelect} />
          </motion.section>
        ) : null}
      </div>
    </LayoutGroup>
  );
}

/**
 * One stage in the swap. The copy that is leaving is inert and hidden from assistive tech: only
 * the new command can be read or focused while the old one fades out.
 */
function StageFrame({ commandId, children }: { commandId: string; children: ReactNode }) {
  const present = useIsPresent();
  // Reduced motion: the new command is simply there, and the old one leaves at once.
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.div
      data-testid="stage"
      data-command-id={commandId}
      data-exiting={present ? undefined : ''}
      aria-hidden={present ? undefined : true}
      inert={!present}
      initial={reduceMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={
        reduceMotion
          ? { opacity: 0, transition: { duration: 0 } }
          : { opacity: 0, y: -12, transition: { duration: 0.18, ease: 'easeIn' } }
      }
      transition={LAYOUT_SPRING}
    >
      {children}
    </motion.div>
  );
}

/** J/K, Enter, B, for traders; hidden on touch layouts where there is no keyboard. */
function KeyHints() {
  const keys: [string, string][] = [
    ['J K', 'Move'],
    ['↵', 'Act'],
    ['B', 'Buy'],
  ];
  return (
    <dl
      aria-label="Keyboard shortcuts"
      className="flex flex-wrap gap-x-4 gap-y-2 font-mono text-[11px] text-muted-foreground"
    >
      {keys.map(([key, action]) => (
        <div key={key} className="flex items-center gap-1.5">
          <dt>
            <kbd className="rounded-[4px] border border-border-strong px-1.5 py-0.5 text-foreground/90">
              {key}
            </kbd>
          </dt>
          <dd className="tracking-[0.12em] uppercase">{action}</dd>
        </div>
      ))}
    </dl>
  );
}

function StageSkeleton() {
  return (
    <div data-testid="stage-skeleton" className="flex flex-col gap-6">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-12 w-full max-w-xl" />
      <Skeleton className="h-12 w-3/4 max-w-lg" />
      <Skeleton className="h-5 w-full max-w-2xl" />
      <Skeleton className="h-44 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    </div>
  );
}

function GlobeSkeleton() {
  return (
    <div
      data-testid="globe-skeleton"
      className="flex min-h-[28rem] items-center justify-center lg:fixed lg:inset-x-0 lg:top-16 lg:bottom-0"
    >
      <Skeleton className="aspect-square w-full max-w-md rounded-full lg:w-[min(85dvh,40rem)] lg:max-w-none" />
    </div>
  );
}

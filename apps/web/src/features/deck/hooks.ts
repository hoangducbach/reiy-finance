'use client';

import type { Command, MarketSessionState } from '@reiy/core';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { isBffError } from '@/lib/api';
import { shouldRetryQuery } from '@/lib/query-client';
import { walletKeys } from '@/features/wallet/api';
import {
  CHART_STALE_MS,
  deckKeys,
  fetchAssetChart,
  fetchScreener,
  fetchWalletBalances,
  fetchWalletPnl,
  fetchWatchlist,
  SCREENER_STALE_MS,
  WATCHLIST_RETRY_DELAY_MS,
  WATCHLIST_STALE_MS,
} from './api';
import { buildMarketRows, type MarketRow } from './markets';
import { parseDeckView, deckViewQuery, type DeckView } from './view';
import { summarizeWallet, type WalletSummary } from './wallet-summary';

/** The deck's mode lives in `?view=`, so a mode can be linked and survives a reload. */
export function useDeckView(): [DeckView, (view: DeckView) => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = parseDeckView(searchParams.get('view'));
  const setView = useCallback(
    (next: DeckView) => {
      // Replace, not push: switching modes is not navigation the back button should replay.
      router.replace(`${pathname}${deckViewQuery(searchParams, next)}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );
  return [view, setView];
}

export function useScreener(enabled = true) {
  return useQuery({
    queryKey: deckKeys.screener(),
    queryFn: ({ signal }) => fetchScreener({ signal }),
    staleTime: SCREENER_STALE_MS,
    enabled,
  });
}

/** A cold command hub answers 503 until its first evaluation: wait it out a few times. */
function retryWatchlist(failureCount: number, error: unknown): boolean {
  if (isBffError(error) && error.status === 503) return failureCount < 3;
  return shouldRetryQuery(failureCount, error);
}

/**
 * The command hub's watchlist. No interval: it is refetched on window focus and when the
 * Command Feed stream reports an event (`lastFeedEventAt`), at most once per stale window, so the
 * rows the feed does not push stay close to the hub without polling.
 */
export function useWatchlist(lastFeedEventAt: number | null) {
  const query = useQuery({
    queryKey: deckKeys.watchlist(),
    queryFn: ({ signal }) => fetchWatchlist({ signal }),
    staleTime: WATCHLIST_STALE_MS,
    refetchOnWindowFocus: true,
    retry: retryWatchlist,
    retryDelay: WATCHLIST_RETRY_DELAY_MS,
  });
  const latest = useRef(query);
  useEffect(() => {
    latest.current = query;
  });
  // Only a new feed event triggers a check; the query state is read at that moment.
  useEffect(() => {
    const { refetch, dataUpdatedAt, isFetching, isSuccess } = latest.current;
    if (lastFeedEventAt === null || !isSuccess || isFetching) return;
    if (lastFeedEventAt - dataUpdatedAt >= WATCHLIST_STALE_MS) void refetch();
  }, [lastFeedEventAt]);
  return query;
}

export interface MarketRowsQuery {
  rows: MarketRow[];
  /** NYSE session of the hub's last evaluation; `null` until the watchlist has loaded. */
  session: MarketSessionState | null;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
}

/**
 * Rows of the Markets view: the watchlist joined with the live feed. The screener is read only
 * when the watchlist failed, as a fallback without token data.
 */
export function useMarketRows(
  commands: readonly Command[],
  lastFeedEventAt: number | null,
): MarketRowsQuery {
  const watchlist = useWatchlist(lastFeedEventAt);
  const screener = useScreener(watchlist.isError);
  const rows = useMemo(
    () =>
      buildMarketRows(
        { watchlist: watchlist.data?.assets ?? null, screener: screener.data ?? null },
        commands,
      ),
    [watchlist.data, screener.data, commands],
  );
  const { refetch: refetchWatchlist, isError: watchlistFailed } = watchlist;
  const { refetch: refetchScreener } = screener;
  const refetch = useCallback(() => {
    void refetchWatchlist();
    // `refetch` ignores `enabled`: ask the fallback only while it is in use.
    if (watchlistFailed) void refetchScreener();
  }, [refetchWatchlist, refetchScreener, watchlistFailed]);
  return {
    rows,
    session: watchlist.data?.session ?? null,
    isPending: watchlist.isPending || (watchlist.isError && screener.isPending),
    isError: watchlist.isError && screener.isError,
    refetch,
  };
}

/** One day of history for the stage chart; live points come from the feed's own updates. */
export function useAssetChart(assetId: string | null) {
  return useQuery({
    queryKey: deckKeys.chart(assetId ?? ''),
    queryFn: ({ signal }) => fetchAssetChart(assetId as string, { signal }),
    enabled: assetId !== null,
    staleTime: CHART_STALE_MS,
    // The devnet demo asset and brand-new assets have no chart: show the fallback at once.
    retry: false,
  });
}

export interface WalletSummaryQuery {
  summary: WalletSummary | null;
  isPending: boolean;
  isError: boolean;
}

/**
 * Balances and PnL of the connected wallet (`networks=solana` on the BFF). Keys sit under
 * `walletKeys.all(address)`, which the trade flow invalidates after a swap lands.
 */
export function useWalletSummary(address: string | null): WalletSummaryQuery {
  const enabled = address !== null;
  const balances = useQuery({
    queryKey: walletKeys.balances(address ?? ''),
    queryFn: ({ signal }) => fetchWalletBalances(address as string, { signal }),
    enabled,
    staleTime: 0,
  });
  const pnl = useQuery({
    queryKey: walletKeys.pnl(address ?? ''),
    queryFn: ({ signal }) => fetchWalletPnl(address as string, { signal }),
    enabled,
    staleTime: 0,
  });
  if (!enabled) return { summary: null, isPending: false, isError: false };
  return {
    summary: balances.data ? summarizeWallet(balances.data, pnl.data) : null,
    isPending: balances.isPending,
    isError: balances.isError,
  };
}

export interface DeckKeyHandlers {
  next: () => void;
  previous: () => void;
  act: () => void;
  buy: () => void;
}

/** Elements whose own keys win: typing, buttons, links, menus, and anything in a dialog. */
function ownsKeys(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="dialog"], [role="menu"], [role="listbox"], [role="tablist"]')) {
    return true;
  }
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest('input, textarea, select') !== null;
}

/**
 * Trader keys for the Commands view: J / ↓ next, K / ↑ previous, Enter the stage's action, B buy.
 * Enter on a focused button or link keeps its native meaning; ↑ / ↓ are taken only outside
 * scrollable controls, and never while a dialog or sheet is open.
 */
export function useDeckKeyboard(enabled: boolean, handlers: DeckKeyHandlers) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (ownsKeys(event.target)) return;
      // A modal open elsewhere (portal) also owns the keyboard.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      const target = event.target instanceof Element ? event.target : null;
      const onControl = target?.closest('button, a[href], summary') !== null && target !== null;
      switch (event.key) {
        case 'j':
        case 'J':
        case 'ArrowDown':
          event.preventDefault();
          ref.current.next();
          return;
        case 'k':
        case 'K':
        case 'ArrowUp':
          event.preventDefault();
          ref.current.previous();
          return;
        case 'Enter':
          if (onControl) return;
          event.preventDefault();
          ref.current.act();
          return;
        case 'b':
        case 'B':
          event.preventDefault();
          ref.current.buy();
          return;
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import { walletKeys } from '@/features/wallet/api';
import {
  CHART_STALE_MS,
  deckKeys,
  fetchAssetChart,
  fetchScreener,
  fetchWalletBalances,
  fetchWalletPnl,
  SCREENER_STALE_MS,
} from './api';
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

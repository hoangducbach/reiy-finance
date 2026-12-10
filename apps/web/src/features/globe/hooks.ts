'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAssetDetail, useTokenSafety } from '@/features/assets/hooks';
import { describeSafety, type SafetyLine } from '@/features/assets/safety-text';
import { fetchScreener, globeKeys, SCREENER_STALE_MS } from './api';
import { fetchGlobeDots } from './dots';

export function useGlobeScreener() {
  return useQuery({
    queryKey: globeKeys.screener,
    queryFn: ({ signal }) => fetchScreener({ signal }),
    staleTime: SCREENER_STALE_MS,
  });
}

/** The land dots: a static file, read once per session. */
export function useGlobeDots(enabled: boolean) {
  return useQuery({
    queryKey: globeKeys.dots,
    queryFn: ({ signal }) => fetchGlobeDots({ signal }),
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  });
}

export interface HudDetails {
  /** Solana token symbols of the asset, e.g. `NVDAx`, `NVDAon`. Empty while loading. */
  tokens: string[];
  /** The first line of the live safety report, null while unknown. */
  safety: SafetyLine | null;
  loading: boolean;
}

/**
 * Tokens and live safety of the asset under the HUD. Waits until the pointer rests on a pin
 * (`delayMs`), so sweeping across the globe does not open a safety stream per pin; one asset at a
 * time ever has a stream open.
 */
export function useHudDetails(
  assetId: string | null,
  knownMint: string | null,
  delayMs = 300,
): HudDetails {
  const settledId = useDebouncedValue(assetId, delayMs);
  const id = settledId === assetId ? settledId : null;
  const detail = useAssetDetail(id);
  const tokens = id ? (detail.data?.solanaTokens ?? []) : [];
  const mint = id ? (knownMint ?? tokens[0]?.solanaMint ?? null) : null;
  const safety = useTokenSafety(mint);
  const line = safety.data ? (describeSafety(safety.data)[0] ?? null) : null;

  return {
    tokens: tokens.map((token) => token.symbol).filter((symbol): symbol is string => !!symbol),
    safety: line,
    loading:
      assetId !== null && (id === null || detail.isPending || (mint !== null && safety.isPending)),
  };
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

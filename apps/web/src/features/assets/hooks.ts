'use client';

import { httpsImageUrl, ISSUER_ID_PATTERN } from '@reiy/core';
import { isAddress } from '@solana/kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef } from 'react';
import { useEventSource } from '@/hooks/use-event-source';
import {
  ASSET_DETAIL_STALE_MS,
  assetKeys,
  fetchAssetDetail,
  fetchIssuerLogo,
  ISSUER_STALE_MS,
  fetchTokenQuotes,
  fetchTokenSafety,
  priceStreamUrl,
  safetyStreamUrl,
  TOKEN_PRICES_STALE_MS,
  type PriceStreamEvents,
  type SafetyStreamEvents,
  type TokenQuotes,
} from './api';

export function useAssetDetail(assetId: string | null) {
  return useQuery({
    queryKey: assetKeys.detail(assetId ?? ''),
    queryFn: ({ signal }) => fetchAssetDetail(assetId as string, { signal }),
    enabled: assetId !== null,
    staleTime: ASSET_DETAIL_STALE_MS,
  });
}

/**
 * The issuer's logo URL for a token badge, or `null` while loading, without an issuer, or when
 * the BFF has none. One query per issuer, shared by every badge on the page. A failed read is not
 * retried: the badge is decoration and the token's text already names the issuer.
 */
export function useIssuerLogo(issuerId: string | null | undefined): string | null {
  const valid =
    typeof issuerId === 'string' &&
    ISSUER_ID_PATTERN.test(issuerId) &&
    // The devnet demo issuer is not on CoinGecko; asking would only cost an upstream 404.
    issuerId !== DEMO_ISSUER_ID;
  const query = useQuery({
    queryKey: assetKeys.issuer(valid ? issuerId : ''),
    queryFn: ({ signal }) => fetchIssuerLogo(issuerId as string, { signal }),
    enabled: valid,
    staleTime: ISSUER_STALE_MS,
    retry: false,
  });
  return valid ? httpsImageUrl(query.data?.image) : null;
}

/**
 * Prices and DEX reserves of a set of mints: the REST read gives the first values and the
 * reserves, then one `EventSource` on `/api/stream/prices` pushes price changes into the same
 * query entry (FRONTEND.md §7). No polling.
 */
export function useLiveTokenQuotes(mints: readonly string[]) {
  const queryClient = useQueryClient();
  const queryKey = assetKeys.quotes(mints);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchTokenQuotes(mints, { signal }),
    enabled: mints.length > 0,
    staleTime: TOKEN_PRICES_STALE_MS,
  });

  const applyPrices = (
    updates: readonly { mint?: unknown; priceUsd?: unknown }[],
    attribution?: string,
  ) => {
    queryClient.setQueryData<TokenQuotes>(queryKey, (previous) => {
      const quotes = { ...previous?.quotes };
      for (const update of updates) {
        const { mint, priceUsd } = update;
        if (typeof mint !== 'string' || !mints.includes(mint)) continue;
        if (typeof priceUsd !== 'number' || !Number.isFinite(priceUsd)) continue;
        quotes[mint] = { reserveUsd: quotes[mint]?.reserveUsd ?? null, priceUsd };
      }
      return { quotes, attribution: attribution ?? previous?.attribution ?? null };
    });
  };

  const stream = useEventSource<PriceStreamEvents>(priceStreamUrl(mints), {
    snapshot: (data) => {
      if (Array.isArray(data?.prices)) applyPrices(data.prices, data.attribution);
    },
    price: (data) => applyPrices([data]),
  });

  return { ...query, streamStatus: stream.status };
}

/**
 * Token2022SafetyGuard report of one mint: a REST read, then live `safety` events from
 * `/api/stream/safety` (account changes and multiplier window boundaries).
 */
export function useTokenSafety(mint: string | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: assetKeys.safety(mint ?? ''),
    queryFn: ({ signal }) => fetchTokenSafety(mint as string, { signal }),
    enabled: mint !== null,
    // Never cached on the server either: a stale "OK to trade" is worse than a refetch.
    staleTime: 0,
  });

  const stream = useEventSource<SafetyStreamEvents>(safetyStreamUrl(mint), {
    safety: (report) => {
      if (mint !== null && report?.mint === mint) {
        queryClient.setQueryData(assetKeys.safety(mint), report);
      }
    },
  });

  return { ...query, streamStatus: stream.status };
}

/** Issuer of the devnet demo token (API.md, "Devnet demo asset"). */
export const DEMO_ISSUER_ID = 'reiy-demo';

const ASSET_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

/**
 * The open asset sheet lives in the URL (`?asset={assetId}&mint={mint}`), so it can be shared and
 * the back button closes it. Invalid values read as absent.
 */
export function useAssetSheetParams() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Whether this page pushed the sheet's history entry: then closing goes back instead of
  // stacking another entry. A shared link opened directly has no entry of ours to pop.
  const pushedRef = useRef(false);

  const rawAsset = searchParams.get('asset');
  const rawMint = searchParams.get('mint');
  const assetId = rawAsset !== null && ASSET_ID.test(rawAsset) ? rawAsset : null;
  const mint = rawMint !== null && isAddress(rawMint) ? rawMint : null;

  const hrefWith = useCallback(
    (asset: string | null, nextMint: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (asset) params.set('asset', asset);
      else params.delete('asset');
      if (asset && nextMint) params.set('mint', nextMint);
      else params.delete('mint');
      const query = params.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [pathname, searchParams],
  );

  const open = useCallback(
    (asset: string, nextMint: string | null) => {
      pushedRef.current = true;
      router.push(hrefWith(asset, nextMint), { scroll: false });
    },
    [hrefWith, router],
  );

  const selectMint = useCallback(
    (nextMint: string) => {
      if (assetId) router.replace(hrefWith(assetId, nextMint), { scroll: false });
    },
    [assetId, hrefWith, router],
  );

  const close = useCallback(() => {
    if (pushedRef.current) {
      pushedRef.current = false;
      router.back();
    } else {
      router.replace(hrefWith(null, null), { scroll: false });
    }
  }, [hrefWith, router]);

  return useMemo(
    () => ({ assetId, mint, open, selectMint, close }),
    [assetId, mint, open, selectMint, close],
  );
}

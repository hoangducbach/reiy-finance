import type {
  OnchainTokenPrices,
  RwaDetail,
  RwaMarketItem,
  WalletBalancesResponse,
  WalletPnlResponse,
} from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import type { ReferencePriceQuote, TokenSafetyReport } from '@reiy/core';
import { PublicKey } from '@solana/web3.js';
import { vi } from 'vitest';
import type { PriceListener } from '@/server/streams/prices';
import type { SafetyListener } from '@/server/streams/safety';

/** Fixtures shared by the command hub, stream and prepare tests. */

export const address = (byte: number): string =>
  new PublicKey(new Uint8Array(32).fill(byte)).toBase58();

export const NVDAX = address(21);
export const NVDAON = address(22);
export const TAKER = address(23);
export const ASSET_ID = 'nvidia';
/** Tuesday 2026-12-08 16:00 UTC: 11:00 in New York, a regular NYSE session. */
export const REGULAR_SESSION_MS = Date.UTC(2026, 11, 8, 16, 0, 0);
/**
 * Tuesday 2026-12-08 13:00 UTC: 08:00 in New York, pre-market. Buy commands only run outside the
 * regular session, so most feed tests use this clock.
 */
export const PRE_MARKET_MS = Date.UTC(2026, 11, 8, 13, 0, 0);
/** Tuesday 2026-12-08 14:29 UTC: one minute before the NYSE opening bell (09:30 New York). */
export const BEFORE_OPEN_MS = Date.UTC(2026, 11, 8, 14, 29, 0);

export function safeReport(mint: string, overrides: Partial<TokenSafetyReport> = {}) {
  const report: TokenSafetyReport = {
    mint,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: null,
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
  return report;
}

export function pausedReport(mint: string): TokenSafetyReport {
  return safeReport(mint, {
    isPaused: true,
    canTrade: false,
    blockReason: 'MINT_PAUSED_BY_ISSUER',
  });
}

export function nvidiaDetail(
  tokens: { mint: string; symbol: string; issuer: string }[],
): RwaDetail {
  return {
    id: ASSET_ID,
    asset_type: 'stock',
    image: {},
    last_updated: '',
    name: 'NVIDIA',
    symbol: 'nvda',
    web_slug: ASSET_ID,
    tokens: tokens.map((token) => ({
      symbol: token.symbol,
      issuer_details: { id: token.issuer },
      platforms: { solana: token.mint },
    })),
  };
}

export const NVIDIA_TOKENS = [
  { mint: NVDAX, symbol: 'NVDAx', issuer: 'xstocks-ecosystem' },
  { mint: NVDAON, symbol: 'NVDAon', issuer: 'ondo-tokenized-assets' },
];

export function eodQuote(symbol: string, priceUsd: number): ReferencePriceQuote {
  return {
    symbol,
    priceUsd,
    session: 'REGULAR',
    updatedAtIso: '2026-12-08T00:00:00.000Z',
    sourceProvider: 'marketstack_eod',
    priceKind: 'eod_close',
  };
}

/** Mutable upstream state behind the fake CoinGecko client. */
export interface FakeMarket {
  prices: Record<string, string | null>;
  reserves: Record<string, string | null>;
  details: RwaDetail[];
  /** mint → [balance, averageBuyUsd] per wallet. */
  wallets: Record<string, Record<string, [string, string | null]>>;
}

export function fakeCoinGecko(market: FakeMarket) {
  const marketItem = (detail: RwaDetail, rank: number): RwaMarketItem => ({
    id: detail.id,
    asset_type: detail.asset_type,
    image: '',
    name: detail.name,
    symbol: detail.symbol,
    tokenized_market_data: { market_cap: 1_000_000 - rank },
  });
  return {
    rwaMarkets: vi.fn(async (params?: { asset_type?: string }) =>
      market.details
        .map(marketItem)
        .filter((item) => (params?.asset_type ?? item.asset_type) === item.asset_type),
    ),
    rwaDetail: vi.fn(async (id: string) => {
      const detail = market.details.find((candidate) => candidate.id === id);
      if (!detail) throw new UpstreamError('coingecko', 404, 'unknown rwa');
      return detail;
    }),
    onchainTokenPrices: vi.fn(async (mints: readonly string[]): Promise<OnchainTokenPrices> => ({
      token_prices: Object.fromEntries(mints.map((m) => [m, market.prices[m] ?? null])),
      total_reserve_in_usd: Object.fromEntries(mints.map((m) => [m, market.reserves[m] ?? null])),
    })),
    walletBalances: vi.fn(async (wallet: string): Promise<WalletBalancesResponse> => {
      const held = market.wallets[wallet] ?? {};
      return {
        data: {
          id: wallet,
          type: 'wallet_balances',
          attributes: {
            wallet_address: wallet,
            total_holdings: 0,
            total_value_usd: '0',
            networks: [],
            balances: Object.entries(held).map(([mint, [balance]]) => ({
              address: mint,
              name: mint,
              symbol: mint,
              network: 'solana',
              token_type: 'non_native',
              coingecko_coin_id: null,
              decimals: 8,
              balance,
              balance_raw: null,
              price_usd: market.prices[mint] ?? null,
              value_usd: null,
              h24_price_change_percentage: null,
              total_reserve_in_usd: null,
            })),
          },
        },
      };
    }),
    walletPnl: vi.fn(async (wallet: string): Promise<WalletPnlResponse> => {
      const held = market.wallets[wallet] ?? {};
      return {
        data: {
          id: wallet,
          type: 'wallet_pnl',
          attributes: {
            wallet_address: wallet,
            total_tokens: 0,
            total_realized_pnl_usd: '0',
            total_unrealized_pnl_usd: '0',
            networks: [],
            token_stats: Object.entries(held).map(([mint, [, averageBuy]]) => ({
              address: mint,
              name: mint,
              symbol: mint,
              network: 'solana',
              decimals: 8,
              realized_pnl_usd: null,
              unrealized_pnl_usd: null,
              average_buy_price_usd: averageBuy,
              average_sell_price_usd: null,
              total_buy_count: 1,
              total_buy_token_amount: '0',
              total_buy_usd: '0',
              total_sell_count: 0,
              total_sell_token_amount: '0',
              total_sell_usd: '0',
            })),
          },
        },
      };
    }),
  };
}

/** A price hub that records subscriptions; `push` sends a tick to every matching listener. */
export function fakePriceHub() {
  const subscriptions: { mints: readonly string[]; listener: PriceListener; active: boolean }[] =
    [];
  const unsubscribe = vi.fn();
  const subscribe = vi.fn((mints: readonly string[], listener: PriceListener) => {
    const entry = { mints, listener, active: true };
    subscriptions.push(entry);
    return {
      snapshot: [],
      status: { source: 'fallback', connected: true } as const,
      unsubscribe: () => {
        entry.active = false;
        unsubscribe(mints);
      },
    };
  });
  return {
    hub: { subscribe },
    subscribe,
    unsubscribe,
    subscriptions,
    push(mint: string, priceUsd: number) {
      for (const entry of subscriptions) {
        if (entry.active && entry.mints.includes(mint)) {
          entry.listener.onPrice({ mint, priceUsd, ts: Date.now() });
        }
      }
    },
  };
}

/** A safety hub with a mutable report per mint; `push` notifies the mint's listeners. */
export function fakeSafetyHub(reports: Record<string, TokenSafetyReport>) {
  const listeners = new Map<string, Set<SafetyListener>>();
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(async (mint: string, listener: SafetyListener) => {
    const report = reports[mint];
    if (!report) throw new UpstreamError('solana-rpc', null, 'no such mint');
    const set = listeners.get(mint) ?? new Set();
    set.add(listener);
    listeners.set(mint, set);
    return {
      snapshot: report,
      unsubscribe: () => {
        set.delete(listener);
        unsubscribe(mint);
      },
    };
  });
  return {
    hub: { subscribe },
    subscribe,
    unsubscribe,
    listeners,
    push(report: TokenSafetyReport) {
      reports[report.mint] = report;
      for (const listener of listeners.get(report.mint) ?? []) listener(report);
    },
  };
}

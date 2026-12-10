/**
 * Response and parameter types for the CoinGecko endpoints this package uses.
 *
 * Shapes follow CoinGecko's official API reference. Fields the reference marks
 * as required are typed as required; fields that may be missing or `null` in
 * practice (new tokens, thin markets) are typed loosely on purpose.
 */

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

/** RWA asset types the API accepts and returns. */
export type RwaAssetType = 'stock' | 'commodity' | 'etf';

export interface ImageSet {
  large?: string;
  small?: string;
  thumb?: string;
}

/** Tokenized market data block shared by /rwas/markets and /rwas/{id}. */
export interface RwaTokenizedMarketData {
  current_price?: number | null;
  high_24h?: number | null;
  low_24h?: number | null;
  market_cap?: number | null;
  market_cap_change_24h?: number | null;
  market_cap_change_percentage_24h?: number | null;
  price_change_24h?: number | null;
  price_change_percentage_24h?: number | null;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  price_change_percentage_14d_in_currency?: number | null;
  price_change_percentage_30d_in_currency?: number | null;
  price_change_percentage_200d_in_currency?: number | null;
  price_change_percentage_1y_in_currency?: number | null;
  total_volume?: number | null;
  last_updated?: string | null;
  sparkline_in_7d?: { price?: number[] };
}

export interface RwaPerpsMarketData {
  open_interest_24h?: number | null;
  volume_24h?: number | null;
}

// ---------------------------------------------------------------------------
// GET /rwas/list
// ---------------------------------------------------------------------------

export interface RwaListParams {
  asset_type?: RwaAssetType;
}

export interface RwaListItem {
  id: string;
  asset_type: RwaAssetType;
  name: string;
  symbol: string;
}

// ---------------------------------------------------------------------------
// GET /rwas/markets
// ---------------------------------------------------------------------------

export type RwaMarketsOrder =
  'market_cap_asc' | 'market_cap_desc' | 'volume_asc' | 'volume_desc' | 'id_asc' | 'id_desc';

export interface RwaMarketsParams {
  asset_type?: RwaAssetType;
  /** Comma-separated RWA ids. */
  ids?: string;
  /** Issuer id from /rwas/issuers/list. */
  issuer?: string;
  /** Comma-separated names. */
  names?: string;
  /** Comma-separated symbols. */
  symbols?: string;
  order?: RwaMarketsOrder;
  page?: number;
  /** 1..250, API default 100. */
  per_page?: number;
  precision?: string;
  /** Comma-separated: 1h, 24h, 7d, 14d, 30d, 200d, 1y. */
  price_change_percentage?: string;
  sparkline?: boolean;
}

export interface RwaMarketItem {
  id: string;
  asset_type: RwaAssetType;
  image: string;
  name: string;
  symbol: string;
  tokenized_market_data: RwaTokenizedMarketData;
}

// ---------------------------------------------------------------------------
// GET /rwas/{id}
// ---------------------------------------------------------------------------

export interface RwaDetailParams {
  tokens?: boolean;
  tokenized_market_data?: boolean;
  perps_market_data?: boolean;
  sparkline?: boolean;
}

/**
 * Value of one entry in a token's `platforms` object. The API reference only
 * says `object`; CoinGecko's coin endpoints use `{ [platformId]: address }`,
 * so both a plain address string and an object with `contract_address` are
 * accepted. Needs live confirmation.
 */
export type RwaTokenPlatformValue =
  | string
  | { contract_address?: string; decimal_place?: number | null; [key: string]: unknown }
  | null;

export interface RwaToken {
  id?: string;
  name?: string;
  symbol?: string;
  issuer_details?: { id?: string; name?: string };
  /** Keyed by platform id (for example `solana`). */
  platforms?: Record<string, RwaTokenPlatformValue>;
  perps_market_data?: RwaPerpsMarketData;
}

export interface RwaDetail {
  id: string;
  asset_type: RwaAssetType;
  image: ImageSet;
  last_updated: string;
  name: string;
  symbol: string;
  web_slug: string;
  perps_market_data?: RwaPerpsMarketData;
  tokenized_market_data?: RwaTokenizedMarketData;
  tokens?: RwaToken[];
}

/** An RWA token that has a Solana deployment, with its mint resolved. */
export type SolanaRwaToken = RwaToken & { solanaMint: string };

// ---------------------------------------------------------------------------
// GET /rwas/{id}/tickers
// ---------------------------------------------------------------------------

export type RwaTickersOrder =
  'last_traded_at_desc' | 'last_traded_at_asc' | 'volume_desc' | 'volume_asc';

export interface RwaTickersParams {
  depth?: boolean;
  dex_pair_format?: 'contract_address' | 'symbol';
  /** Comma-separated exchange ids. */
  exchange_ids?: string;
  /** Comma-separated issuer ids. */
  issuer_ids?: string;
  order?: RwaTickersOrder;
  page?: number;
}

export interface ConvertedValues {
  btc?: number;
  eth?: number;
  usd?: number;
}

export interface RwaTicker {
  base: string;
  target: string;
  market: {
    name?: string;
    identifier?: string;
    logo?: string;
    has_trading_incentive?: boolean;
  };
  last: number;
  volume: number;
  converted_last: ConvertedValues;
  converted_volume: ConvertedValues;
  bid_ask_spread_percentage: number | null;
  /** Only present when `depth=true`. */
  cost_to_move_up_usd?: number | null;
  /** Only present when `depth=true`. */
  cost_to_move_down_usd?: number | null;
  is_anomaly: boolean;
  is_stale: boolean;
  last_traded_at: string;
  last_fetch_at?: string;
  timestamp?: string;
  trade_url: string | null;
  token_info_url: string | null;
  coin_id: string;
  coin_mcap_usd?: number | null;
  target_coin_id?: string;
}

export interface RwaTickersResponse {
  name: string;
  tickers: RwaTicker[];
}

// ---------------------------------------------------------------------------
// GET /rwas/{id}/market_chart
// ---------------------------------------------------------------------------

export interface RwaMarketChartParams {
  /** Any integer, or `max`. */
  days: number | 'max';
  interval?: '5m' | 'hourly' | 'daily';
  precision?: string;
}

/** Each point is `[unixMillis, value]`. */
export interface RwaMarketChart {
  tokenized_prices: number[][];
  tokenized_market_caps: number[][];
  tokenized_total_volumes: number[][];
}

// ---------------------------------------------------------------------------
// GET /rwas/issuers/list
// ---------------------------------------------------------------------------

export interface RwaIssuerListItem {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// GET /rwas/issuers/{id}
// ---------------------------------------------------------------------------

export interface RwaIssuer {
  id: string;
  name: string;
  market_cap: number;
  market_cap_change_24h: number;
  volume_24h: number;
  updated_at: string;
  image?: ImageSet;
  tokens?: Pick<RwaToken, 'id' | 'name' | 'symbol' | 'platforms'>[];
}

// ---------------------------------------------------------------------------
// GET /onchain/simple/networks/{network}/token_price/{addresses}
// ---------------------------------------------------------------------------

/** Maps keyed by token address. Values are decimal strings or `null`. */
export interface OnchainTokenPriceAttributes {
  token_prices: Record<string, string | null>;
  total_reserve_in_usd?: Record<string, string | null>;
  market_cap_usd?: Record<string, string | null>;
  h24_volume_usd?: Record<string, string | null>;
  h24_price_change_percentage?: Record<string, string | null>;
  last_trade_timestamp?: Record<string, number | string | null>;
}

export interface OnchainTokenPriceResponse {
  data: { id: string; type: string; attributes: OnchainTokenPriceAttributes };
}

/** Result of `onchainTokenPrices`: attributes of every chunk merged. */
export interface OnchainTokenPrices {
  token_prices: Record<string, string | null>;
  total_reserve_in_usd: Record<string, string | null>;
}

// ---------------------------------------------------------------------------
// GET /onchain/networks/{network}/tokens/{address}/info
// ---------------------------------------------------------------------------

export interface OnchainTokenInfoAttributes {
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  coingecko_coin_id: string | null;
  image_url: string | null;
  image?: ImageSet;
  banner_image_url?: string | null;
  description?: string | null;
  categories?: string[];
  gt_category_ids?: string[];
  websites?: string[];
  discord_url?: string | null;
  telegram_handle?: string | null;
  twitter_handle?: string | null;
  farcaster_url?: string | null;
  zora_url?: string | null;
  /** GeckoTerminal trust score, 0..100. */
  gt_score: number | null;
  gt_score_details?: {
    pool?: number;
    transaction?: number;
    creation?: number;
    info?: number;
    holders?: number;
  };
  gt_verified?: boolean;
  /** Authority address, or a status string such as `no`, or `null`. */
  mint_authority: string | null;
  /** Authority address, or a status string such as `no`, or `null`. */
  freeze_authority: string | null;
  /** The reference types this as `boolean | string`. */
  is_honeypot: boolean | string | null;
  is_nsfw?: boolean;
  holders?: {
    count?: number;
    distribution_percentage?: Record<string, string | number>;
    last_updated?: string;
  };
  developer_address?: string | null;
  developer_holding_percentage?: string | null;
}

export interface OnchainTokenInfoResponse {
  data: { id: string; type: string; attributes: OnchainTokenInfoAttributes };
}

// ---------------------------------------------------------------------------
// GET /onchain/networks/{network}/tokens/{address}/top_holders
// ---------------------------------------------------------------------------

export interface OnchainTopHoldersParams {
  /** Number of holders, or `max`. Solana returns at most 40. */
  holders?: number | 'max';
  include_pnl_details?: boolean;
}

export interface OnchainTopHolder {
  rank: number;
  address: string;
  /** Wallet label, e.g. `Liquidity Pool`. The spec calls this `wallet_tag`. */
  label: string | null;
  amount: string;
  percentage: string;
  value: string;
  explorer_url?: string;
  average_buy_price_usd?: string | null;
  realized_pnl_usd?: string | null;
  realized_pnl_percentage?: string | null;
  unrealized_pnl_usd?: string | null;
  unrealized_pnl_percentage?: string | null;
  total_buy_count?: number;
  total_sell_count?: number;
}

export interface OnchainTopHoldersResponse {
  data: {
    id: string;
    type: string;
    attributes: { holders: OnchainTopHolder[]; last_updated_at: string };
  };
}

// ---------------------------------------------------------------------------
// GET /onchain/wallets/{address}/balances
// ---------------------------------------------------------------------------

export interface WalletBalanceItem {
  address: string;
  name: string;
  symbol: string;
  network: string;
  /** `native` or `non_native`. */
  token_type: string;
  coingecko_coin_id: string | null;
  decimals: number | null;
  /** Human-readable amount. Can be `null` for new tokens (spec §3.2). */
  balance: string | null;
  /** Amount in base units as an integer string. */
  balance_raw: string | null;
  price_usd: string | null;
  value_usd: string | null;
  h24_price_change_percentage: string | null;
  total_reserve_in_usd: string | null;
}

export interface WalletNetworkSummary {
  network: string;
  holdings: number;
  value_usd: string;
  last_updated_at: string;
}

export interface WalletBalancesResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      wallet_address: string;
      total_holdings: number;
      total_value_usd: string;
      networks: WalletNetworkSummary[];
      balances: WalletBalanceItem[];
    };
  };
}

// ---------------------------------------------------------------------------
// GET /onchain/wallets/{address}/pnl
// ---------------------------------------------------------------------------

export interface WalletTokenStat {
  address: string;
  name: string;
  symbol: string;
  network: string;
  decimals: number | null;
  realized_pnl_usd: string | null;
  unrealized_pnl_usd: string | null;
  average_buy_price_usd: string | null;
  average_sell_price_usd: string | null;
  total_buy_count: number;
  total_buy_token_amount: string;
  total_buy_usd: string;
  total_sell_count: number;
  total_sell_token_amount: string;
  total_sell_usd: string;
}

export interface WalletPnlNetworkSummary {
  network: string;
  tokens: number;
  realized_pnl_usd: string;
  unrealized_pnl_usd: string;
}

export interface WalletPnlResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      wallet_address: string;
      total_tokens: number;
      total_realized_pnl_usd: string;
      total_unrealized_pnl_usd: string;
      networks: WalletPnlNetworkSummary[];
      token_stats: WalletTokenStat[];
    };
  };
}

// ---------------------------------------------------------------------------
// GET /onchain/networks/{network}/tokens/{address}/pools
// ---------------------------------------------------------------------------

export interface OnchainRelationship {
  data?: { id: string; type: string } | null;
}

export interface OnchainPool {
  /** `{network}_{pool address}`, e.g. `solana_8sLb…`. */
  id: string;
  type: string;
  attributes: {
    address: string;
    name: string;
    /** USD decimal string; `null` when unknown. */
    reserve_in_usd: string | null;
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
  };
  relationships?: {
    /** `data.id` is `{network}_{token address}`. */
    base_token?: OnchainRelationship;
    quote_token?: OnchainRelationship;
    dex?: OnchainRelationship;
  };
}

export interface OnchainTokenPoolsResponse {
  data: OnchainPool[];
}

// ---------------------------------------------------------------------------
// GET /onchain/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}
// ---------------------------------------------------------------------------

export interface OnchainPoolOhlcvParams {
  /** Only daily candles are used (spec §8.6). */
  timeframe: 'day';
  /** `base`, `quote` or a token address: whose price the candles show. */
  token?: string;
  currency?: 'usd' | 'token';
  /** Candles to return; the API allows at most 1000. */
  limit?: number;
}

export interface OnchainPoolOhlcvResponse {
  data: {
    id: string;
    type: string;
    /** `[unixSeconds, open, high, low, close, volume]`, newest first. */
    attributes: { ohlcv_list: number[][] };
  };
  meta?: {
    base?: { address?: string; symbol?: string; name?: string };
    quote?: { address?: string; symbol?: string; name?: string };
  };
}

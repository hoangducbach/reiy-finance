/**
 * CoinGecko Pro API v3 mock, mounted under /coingecko/api/v3.
 * Shapes follow packages/coingecko/src/types.ts.
 */
import {
  COMMAND_FEED_TOKENS,
  FIXED_NOW_ISO,
  PAUSED_MINT,
  USDC_MINT,
  XSTOCK_MINT,
  catalog,
  solana,
} from './fixtures.mjs';
import { HttpError, isBase58Address } from './http.mjs';

const RWA = catalog.rwa;
const FEED = catalog.commandFeed;
const IMAGE_BASE = 'https://mock-upstream.invalid/images';

const rwaAssets = [
  {
    id: RWA.xstock,
    asset_type: 'stock',
    name: 'NVIDIA',
    symbol: 'NVDA',
    web_slug: 'nvidia-tokenized-stock',
    issuers: ['xstocks', 'ondo'],
    price: Number(catalog.prices.xstock),
    marketCap: 1_234_567_890,
    volume: 45_678_901,
    tokens: [
      {
        id: 'nvidia-xstock',
        name: 'NVIDIA xStock',
        symbol: 'NVDAX',
        issuer_details: { id: 'xstocks', name: 'xStocks' },
        platforms: {
          solana: XSTOCK_MINT,
          ethereum: '0x00000000000000000000000000000000000e2e01',
        },
      },
      {
        id: 'nvidia-ondo-tokenized-stock',
        name: 'NVIDIA (Ondo Tokenized)',
        symbol: 'NVDAON',
        issuer_details: { id: 'ondo', name: 'Ondo Global Markets' },
        // No Solana deployment: must not appear in `solanaTokens`.
        platforms: { ethereum: '0x00000000000000000000000000000000000e2e02' },
      },
    ],
  },
  {
    id: RWA.paused,
    asset_type: 'stock',
    name: 'Paused Corp',
    symbol: 'PAUS',
    web_slug: 'paused-corp-tokenized-stock',
    issuers: ['xstocks'],
    price: Number(catalog.prices.paused),
    marketCap: 9_876_543,
    volume: 123_456,
    tokens: [
      {
        id: 'paused-corp-xstock',
        name: 'Paused Corp xStock',
        // Lowercase like CoinGecko sends it; the BFF shows `PAUSx`.
        symbol: 'pausx',
        issuer_details: { id: 'xstocks', name: 'xStocks' },
        platforms: { solana: { contract_address: PAUSED_MINT, decimal_place: 8 } },
      },
    ],
  },
  {
    // The Command Feed fixture: an ETF, so the `asset_type=stock` screener tests do not see it.
    id: FEED.rwa,
    asset_type: 'etf',
    name: FEED.name,
    symbol: FEED.ticker,
    web_slug: FEED.rwa,
    issuers: ['xstocks', 'ondo'],
    price: Number(FEED.tokens.xstock.price),
    marketCap: 2_345_678_901,
    volume: 98_765_432,
    tokens: [
      {
        id: 'sp500-xstock',
        name: 'S&P 500 xStock',
        symbol: FEED.tokens.xstock.symbol,
        issuer_details: { id: 'xstocks', name: 'xStocks' },
        platforms: { solana: FEED.tokens.xstock.mint },
      },
      {
        id: 'sp500-ondo-tokenized-etf',
        name: 'S&P 500 (Ondo Tokenized)',
        symbol: FEED.tokens.ondo.symbol,
        issuer_details: { id: 'ondo', name: 'Ondo Global Markets' },
        platforms: { solana: { contract_address: FEED.tokens.ondo.mint, decimal_place: 8 } },
      },
    ],
  },
  {
    id: 'gold-tokenized-commodity',
    asset_type: 'commodity',
    name: 'Gold',
    symbol: 'XAU',
    web_slug: 'gold-tokenized-commodity',
    issuers: ['tessera'],
    price: 2650.5,
    marketCap: 555_000_000,
    volume: 7_000_000,
    tokens: [],
  },
];

function marketData(asset) {
  return {
    current_price: asset.price,
    high_24h: asset.price * 1.02,
    low_24h: asset.price * 0.98,
    market_cap: asset.marketCap,
    market_cap_change_24h: 1234.5,
    market_cap_change_percentage_24h: 0.42,
    price_change_24h: 1.5,
    price_change_percentage_24h: 0.83,
    total_volume: asset.volume,
    last_updated: FIXED_NOW_ISO,
  };
}

function marketItem(asset) {
  return {
    id: asset.id,
    asset_type: asset.asset_type,
    image: `${IMAGE_BASE}/${asset.id}.png`,
    name: asset.name,
    symbol: asset.symbol,
    tokenized_market_data: marketData(asset),
  };
}

function detail(asset) {
  return {
    id: asset.id,
    asset_type: asset.asset_type,
    image: {
      large: `${IMAGE_BASE}/${asset.id}-large.png`,
      small: `${IMAGE_BASE}/${asset.id}-small.png`,
      thumb: `${IMAGE_BASE}/${asset.id}-thumb.png`,
    },
    last_updated: FIXED_NOW_ISO,
    name: asset.name,
    symbol: asset.symbol,
    web_slug: asset.web_slug,
    perps_market_data: { open_interest_24h: null, volume_24h: null },
    tokenized_market_data: marketData(asset),
    tokens: asset.tokens,
  };
}

/** `/rwas/issuers/{id}`: the BFF keeps only id, name and the `small` logo. */
function issuerDetail(issuer) {
  const tokens = rwaAssets.flatMap((asset) =>
    asset.tokens
      .filter((token) => token.issuer_details?.id === issuer.id)
      .map(({ id, name, symbol, platforms }) => ({ id, name, symbol, platforms })),
  );
  return {
    id: issuer.id,
    name: issuer.name,
    market_cap: 1_000_000 * (tokens.length + 1),
    market_cap_change_24h: 1234.5,
    volume_24h: 98_765,
    updated_at: FIXED_NOW_ISO,
    image: {
      thumb: `${IMAGE_BASE}/issuers/${issuer.id}-thumb.png`,
      small: `${IMAGE_BASE}/issuers/${issuer.id}-small.png`,
      large: `${IMAGE_BASE}/issuers/${issuer.id}-large.png`,
    },
    tokens,
  };
}

function ticker(asset, index, depth) {
  const base = {
    base: asset.symbol,
    target: 'USDC',
    market: {
      name: index === 0 ? 'Raydium' : 'Kraken',
      identifier: index === 0 ? 'raydium' : 'kraken',
      has_trading_incentive: false,
    },
    last: asset.price,
    volume: 1000 + index,
    converted_last: { usd: asset.price, btc: 0.0018, eth: 0.05 },
    converted_volume: { usd: (1000 + index) * asset.price },
    bid_ask_spread_percentage: 0.12,
    is_anomaly: false,
    is_stale: false,
    last_traded_at: FIXED_NOW_ISO,
    last_fetch_at: FIXED_NOW_ISO,
    timestamp: FIXED_NOW_ISO,
    trade_url: null,
    token_info_url: null,
    coin_id: asset.tokens[0]?.id ?? asset.id,
    target_coin_id: 'usd-coin',
  };
  return depth ? { ...base, cost_to_move_up_usd: 25_000, cost_to_move_down_usd: 24_000 } : base;
}

function chartSeries(days, start, step) {
  const points = days === 'max' ? 60 : days === 1 ? 24 : Math.min(days, 90);
  const end = Date.parse(FIXED_NOW_ISO);
  const span = days === 'max' ? 3 * 365 * 86_400_000 : days * 86_400_000;
  return Array.from({ length: points }, (_, i) => [
    Math.round(end - span + ((i + 1) * span) / points),
    start + i * step,
  ]);
}

/** Token data the /onchain endpoints know about. */
const onchainTokens = {
  [XSTOCK_MINT]: {
    name: 'NVIDIA xStock',
    symbol: 'NVDAX',
    decimals: 8,
    price: catalog.prices.xstock,
  },
  [PAUSED_MINT]: {
    name: 'Paused Corp xStock',
    symbol: 'PAUSX',
    decimals: 8,
    price: catalog.prices.paused,
  },
  [USDC_MINT]: { name: 'USD Coin', symbol: 'USDC', decimals: 6, price: catalog.prices.usdc },
  ...Object.fromEntries(
    COMMAND_FEED_TOKENS.map((token) => [
      token.mint,
      {
        name: token.symbol,
        symbol: token.symbol,
        decimals: 8,
        price: token.price,
        reserveUsd: token.reserveUsd,
      },
    ]),
  ),
};

/** Prices the tests changed through `POST /__prices`, by mint. */
const priceOverrides = new Map();

/**
 * Sets the onchain USD price of a known token (decimal string), or restores the fixture price
 * with `null`. Lets the Command Feed tests move a market.
 */
export function setOnchainPrice(mint, price) {
  if (!onchainTokens[mint]) throw new HttpError(404, { error: `unknown token ${mint}` });
  if (price === null) priceOverrides.delete(mint);
  else priceOverrides.set(mint, String(price));
}

function onchainPrice(address) {
  return priceOverrides.get(address) ?? onchainTokens[address]?.price ?? null;
}

function tokenInfo(address) {
  const token = onchainTokens[address];
  return {
    data: {
      id: `solana_${address}`,
      type: 'token',
      attributes: {
        address,
        name: token.name,
        symbol: token.symbol,
        decimals: token.decimals,
        coingecko_coin_id: null,
        image_url: `${IMAGE_BASE}/${token.symbol.toLowerCase()}.png`,
        description: `${token.name} (e2e fixture)`,
        categories: ['Tokenized Stock'],
        websites: [],
        gt_score: 87.5,
        gt_verified: true,
        mint_authority: 'no',
        freeze_authority: 'no',
        is_honeypot: false,
        holders: {
          count: 1234,
          distribution_percentage: {
            top_10: '45.1',
            '11_30': '20.3',
            '31_50': '9.8',
            rest: '24.8',
          },
          last_updated: FIXED_NOW_ISO,
        },
      },
    },
  };
}

function topHolders(address, count) {
  const holders = Array.from({ length: count }, (_, i) => ({
    rank: i + 1,
    address: `${solana.wallets.trader.slice(0, 30)}${String(i).padStart(2, '0')}`,
    label: i === 0 ? 'Liquidity Pool' : null,
    amount: String(10_000 - i * 100),
    percentage: (5 - i * 0.1).toFixed(2),
    value: String((10_000 - i * 100) * Number(onchainTokens[address].price)),
    explorer_url: `https://solscan.io/account/holder-${i + 1}`,
  }));
  return {
    data: {
      id: `solana_${address}`,
      type: 'top_holder',
      attributes: { holders, last_updated_at: FIXED_NOW_ISO },
    },
  };
}

/** Balances the trader holds per the Solana fixtures; any other wallet holds the same set. */
function walletBalances(wallet) {
  const empty = wallet === solana.wallets.empty;
  const balances = empty
    ? []
    : [
        {
          address: XSTOCK_MINT,
          name: 'NVIDIA xStock',
          symbol: 'NVDAX',
          network: 'solana',
          token_type: 'non_native',
          coingecko_coin_id: null,
          decimals: 8,
          balance: '12.5',
          balance_raw: '1250000000',
          price_usd: catalog.prices.xstock,
          value_usd: String(12.5 * Number(catalog.prices.xstock)),
          h24_price_change_percentage: '0.83',
          total_reserve_in_usd: '5000000',
        },
        {
          address: USDC_MINT,
          name: 'USD Coin',
          symbol: 'USDC',
          network: 'solana',
          token_type: 'non_native',
          coingecko_coin_id: 'usd-coin',
          decimals: 6,
          balance: '500',
          balance_raw: '500000000',
          price_usd: catalog.prices.usdc,
          value_usd: '500.05',
          h24_price_change_percentage: '0.01',
          total_reserve_in_usd: '900000000',
        },
        {
          // A brand-new token: CoinGecko can return a null balance (spec §3.2).
          address: PAUSED_MINT,
          name: 'Paused Corp xStock',
          symbol: 'PAUSX',
          network: 'solana',
          token_type: 'non_native',
          coingecko_coin_id: null,
          decimals: 8,
          balance: null,
          balance_raw: null,
          price_usd: null,
          value_usd: null,
          h24_price_change_percentage: null,
          total_reserve_in_usd: null,
        },
      ];
  return {
    data: {
      id: wallet,
      type: 'wallet_balances',
      attributes: {
        wallet_address: wallet,
        total_holdings: balances.length,
        total_value_usd: empty ? '0' : '2767.8',
        networks: [
          {
            network: 'solana',
            holdings: balances.length,
            value_usd: empty ? '0' : '2767.8',
            last_updated_at: FIXED_NOW_ISO,
          },
        ],
        balances,
      },
    },
  };
}

function walletPnl(wallet) {
  const empty = wallet === solana.wallets.empty;
  const tokenStats = empty
    ? []
    : [
        {
          address: XSTOCK_MINT,
          name: 'NVIDIA xStock',
          symbol: 'NVDAX',
          network: 'solana',
          decimals: 8,
          realized_pnl_usd: '12.34',
          unrealized_pnl_usd: '56.78',
          average_buy_price_usd: '176.9',
          average_sell_price_usd: null,
          total_buy_count: 3,
          total_buy_token_amount: '12.5',
          total_buy_usd: '2211.25',
          total_sell_count: 0,
          total_sell_token_amount: '0',
          total_sell_usd: '0',
        },
      ];
  return {
    data: {
      id: wallet,
      type: 'wallet_pnl',
      attributes: {
        wallet_address: wallet,
        total_tokens: tokenStats.length,
        total_realized_pnl_usd: empty ? '0' : '12.34',
        total_unrealized_pnl_usd: empty ? '0' : '56.78',
        networks: [
          {
            network: 'solana',
            tokens: tokenStats.length,
            realized_pnl_usd: empty ? '0' : '12.34',
            unrealized_pnl_usd: empty ? '0' : '56.78',
          },
        ],
        token_stats: tokenStats,
      },
    },
  };
}

/**
 * Daily history for the Command Feed confidence (spec §8.6). Only the ETF's tokens have a pool;
 * its address is the mint itself, so the OHLCV route knows the token. Their daily closes sit
 * ±0.2% around the $600 NYSE close (Marketstack mock), so today's 1% discount is rare.
 */
const HISTORY_CLOSE = catalog.referencePrice.closes[FEED.ticker];

function tokenPools(mint) {
  const token = COMMAND_FEED_TOKENS.find((candidate) => candidate.mint === mint);
  if (!token) return [];
  return [
    {
      id: `solana_${mint}`,
      type: 'pool',
      attributes: {
        address: mint,
        name: `${token.symbol} / USDC`,
        reserve_in_usd: token.reserveUsd,
      },
      relationships: {
        base_token: { data: { id: `solana_${mint}`, type: 'token' } },
        quote_token: { data: { id: `solana_${USDC_MINT}`, type: 'token' } },
      },
    },
  ];
}

function poolOhlcv(pool, token, limit) {
  if (!COMMAND_FEED_TOKENS.some((candidate) => candidate.mint === pool))
    throw notFound(`pool ${pool}`);
  if (token !== pool) throw new HttpError(400, { error: 'token must be the pool token' });
  const DAY_S = 24 * 60 * 60;
  const today = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S;
  const rows = [];
  for (let i = 0; i < limit; i += 1) {
    const day = today - i * DAY_S;
    const close = HISTORY_CLOSE * ((day / DAY_S) % 2 === 0 ? 1.002 : 0.998);
    rows.push([day, close, close, close, close, 1000]);
  }
  return {
    data: { id: `e2e-${pool}`, type: 'ohlcv_request_response', attributes: { ohlcv_list: rows } },
  };
}

function notFound(what) {
  return new HttpError(404, { error: `${what} not found` });
}

function requireSolanaNetwork(network) {
  if (network !== 'solana') throw notFound(`network ${network}`);
}

/** Special RWA ids that make the mock fail, to exercise the BFF error mapping. */
function failForSpecialId(id, apiKey) {
  if (id === RWA.rateLimited) {
    throw new HttpError(429, { status: { error_code: 429, error_message: 'Rate limit exceeded' } });
  }
  if (id === RWA.upstreamError) {
    // Echo the key, as a misbehaving upstream might: the BFF must never pass it on.
    throw new HttpError(500, { error: `internal error while serving key ${apiKey}` });
  }
}

/**
 * @param {{ method: string, path: string, searchParams: URLSearchParams, headers: import('node:http').IncomingHttpHeaders }} request
 * @returns {{ status: number, body: unknown }}
 */
export function handleCoinGecko({ method, path, searchParams, headers }) {
  const apiKey = headers['x-cg-pro-api-key'];
  if (typeof apiKey !== 'string' || apiKey === '') {
    throw new HttpError(401, {
      status: { error_code: 10002, error_message: 'API Key Missing (x-cg-pro-api-key)' },
    });
  }
  if (method !== 'GET') throw new HttpError(405, { error: 'method not allowed' });

  const q = (name) => searchParams.get(name) ?? undefined;
  const segments = path.split('/').filter(Boolean).map(decodeURIComponent);

  // /rwas/...
  if (segments[0] === 'rwas') {
    if (segments.length === 2 && segments[1] === 'markets') {
      const perPage = q('per_page') === undefined ? 100 : Number(q('per_page'));
      const page = q('page') === undefined ? 1 : Number(q('page'));
      if (!Number.isInteger(perPage) || perPage < 1 || perPage > 250) {
        throw new HttpError(400, { error: 'per_page must be between 1 and 250' });
      }
      if (!Number.isInteger(page) || page < 1) {
        throw new HttpError(400, { error: 'page must be a positive integer' });
      }
      let items = rwaAssets;
      if (q('asset_type')) items = items.filter((a) => a.asset_type === q('asset_type'));
      if (q('issuer')) items = items.filter((a) => a.issuers.includes(q('issuer')));
      if (q('order') === 'market_cap_asc') items = [...items].reverse();
      items = items.slice((page - 1) * perPage, page * perPage);
      return { status: 200, body: items.map(marketItem) };
    }
    if (segments.length === 3 && segments[1] === 'issuers' && segments[2] === 'list') {
      return { status: 200, body: catalog.issuers };
    }
    if (segments.length === 3 && segments[1] === 'issuers') {
      const issuer = catalog.issuers.find((item) => item.id === segments[2]);
      if (!issuer) throw notFound(`issuer ${segments[2]}`);
      return { status: 200, body: issuerDetail(issuer) };
    }
    const id = segments[1];
    failForSpecialId(id, apiKey);
    const asset = rwaAssets.find((a) => a.id === id);
    if (!asset) throw notFound(`rwa ${id}`);
    if (segments.length === 2) return { status: 200, body: detail(asset) };
    if (segments.length === 3 && segments[2] === 'tickers') {
      const depth = q('depth') === 'true';
      return {
        status: 200,
        body: { name: asset.name, tickers: [0, 1].map((i) => ticker(asset, i, depth)) },
      };
    }
    if (segments.length === 3 && segments[2] === 'market_chart') {
      const raw = q('days');
      const days = raw === 'max' ? 'max' : Number(raw);
      if (days !== 'max' && (!Number.isInteger(days) || days < 1)) {
        throw new HttpError(400, { error: 'days is required (integer or max)' });
      }
      return {
        status: 200,
        body: {
          tokenized_prices: chartSeries(days, asset.price, 0.1),
          tokenized_market_caps: chartSeries(days, asset.marketCap, 1000),
          tokenized_total_volumes: chartSeries(days, asset.volume, 10),
        },
      };
    }
    throw notFound(path);
  }

  // /onchain/...
  if (segments[0] === 'onchain') {
    // /onchain/networks/{network}/tokens/{address}/pools and .../pools/{pool}/ohlcv/day
    if (segments[1] === 'networks' && segments[3] === 'tokens' && segments[5] === 'pools') {
      requireSolanaNetwork(segments[2]);
      return { status: 200, body: { data: tokenPools(segments[4]) } };
    }
    if (segments[1] === 'networks' && segments[3] === 'pools' && segments[5] === 'ohlcv') {
      requireSolanaNetwork(segments[2]);
      if (segments[6] !== 'day') throw notFound(`timeframe ${segments[6]}`);
      return { status: 200, body: poolOhlcv(segments[4], q('token'), Number(q('limit') ?? 100)) };
    }
    // /onchain/simple/networks/{network}/token_price/{addresses}
    if (segments[1] === 'simple' && segments[2] === 'networks' && segments[4] === 'token_price') {
      requireSolanaNetwork(segments[3]);
      const addresses = (segments[5] ?? '').split(',').filter(Boolean);
      if (addresses.length === 0 || addresses.length > 30) {
        throw new HttpError(400, { error: 'between 1 and 30 addresses are allowed' });
      }
      const tokenPrices = {};
      const reserves = {};
      for (const address of addresses) {
        tokenPrices[address] = onchainPrice(address);
        const token = onchainTokens[address];
        reserves[address] = token ? (token.reserveUsd ?? '5000000.0') : null;
      }
      const body = {
        data: {
          id: `e2e-${addresses.length}`,
          type: 'simple_token_price',
          attributes: { token_prices: tokenPrices },
        },
      };
      if (q('include_total_reserve_in_usd') === 'true') {
        body.data.attributes.total_reserve_in_usd = reserves;
      }
      return { status: 200, body };
    }
    // /onchain/networks/{network}/tokens/{address}/(info|top_holders)
    if (segments[1] === 'networks' && segments[3] === 'tokens' && segments.length === 6) {
      requireSolanaNetwork(segments[2]);
      const address = segments[4];
      if (!onchainTokens[address]) throw notFound(`token ${address}`);
      if (segments[5] === 'info') return { status: 200, body: tokenInfo(address) };
      if (segments[5] === 'top_holders') {
        const requested = q('holders');
        const count = requested === undefined ? 10 : requested === 'max' ? 40 : Number(requested);
        return { status: 200, body: topHolders(address, Math.min(Math.max(count, 1), 40)) };
      }
    }
    // /onchain/wallets/{address}/(balances|pnl)
    if (segments[1] === 'wallets' && segments.length === 4) {
      const wallet = segments[2];
      if (q('networks') !== 'solana') {
        throw new HttpError(400, {
          error: `e2e mock: networks must be 'solana' (got ${JSON.stringify(q('networks') ?? null)})`,
        });
      }
      if (!isBase58Address(wallet)) throw new HttpError(400, { error: 'invalid wallet address' });
      if (segments[3] === 'balances') return { status: 200, body: walletBalances(wallet) };
      if (segments[3] === 'pnl') return { status: 200, body: walletPnl(wallet) };
    }
  }

  throw notFound(path);
}

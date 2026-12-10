/**
 * Where each stock sits on the globe: a curated static list keyed by CoinGecko RWA asset id
 * (ids checked against `/rwas/list` on 2026-12-10). Companies are pinned at their corporate
 * headquarters (the principal executive office of their latest annual report), ETFs at their
 * listing exchange. Coordinates are rounded to about 100 m; they place a dot, nothing more.
 *
 * Left out on purpose: companies without a headquarters (Coinbase is remote-first), and ids whose
 * pin would sit on top of another one (GLD, VTI and IWM share SPY's NYSE Arca pin). An asset that
 * is not here still shows in the list, without a pin.
 */
export interface HqLocation {
  /** CoinGecko RWA asset id, e.g. `nvidia`. */
  assetId: string;
  name: string;
  /** US ticker of the underlying, for the logo fallback and the HUD. */
  ticker: string;
  /** City and ISO country code, e.g. `Santa Clara, US`. */
  city: string;
  /** `hq` for a company headquarters, `exchange` for an ETF's listing venue. */
  kind: 'hq' | 'exchange';
  lat: number;
  lng: number;
}

export const HQ_LOCATIONS: readonly HqLocation[] = [
  hq('nvidia', 'NVIDIA', 'NVDA', 'Santa Clara, US', 37.3706, -121.967),
  hq('apple', 'Apple', 'AAPL', 'Cupertino, US', 37.3349, -122.009),
  hq('alphabet-class-a', 'Alphabet', 'GOOGL', 'Mountain View, US', 37.422, -122.0841),
  hq('meta-platforms', 'Meta Platforms', 'META', 'Menlo Park, US', 37.4848, -122.1484),
  hq('microsoft', 'Microsoft', 'MSFT', 'Redmond, US', 47.6396, -122.1283),
  hq('amazon', 'Amazon', 'AMZN', 'Seattle, US', 47.6222, -122.3366),
  hq('tesla', 'Tesla', 'TSLA', 'Austin, US', 30.2218, -97.6177),
  hq('palantir-technologies', 'Palantir', 'PLTR', 'Denver, US', 39.7508, -104.9966),
  hq('gamestop', 'GameStop', 'GME', 'Grapevine, US', 32.9272, -97.081),
  hq('exxon-mobil', 'Exxon Mobil', 'XOM', 'Spring, US', 30.0855, -95.421),
  hq('walmart', 'Walmart', 'WMT', 'Bentonville, US', 36.365, -94.2172),
  hq('unitedhealth', 'UnitedHealth', 'UNH', 'Minnetonka, US', 44.9025, -93.414),
  hq('eli-lilly', 'Eli Lilly', 'LLY', 'Indianapolis, US', 39.7578, -86.153),
  hq('procter-gamble', 'Procter & Gamble', 'PG', 'Cincinnati, US', 39.1029, -84.507),
  hq('mcdonald-s', "McDonald's", 'MCD', 'Chicago, US', 41.8835, -87.6533),
  hq('coca-cola', 'Coca-Cola', 'KO', 'Atlanta, US', 33.771, -84.3965),
  hq('microstrategy', 'Strategy', 'MSTR', 'Tysons, US', 38.9163, -77.2224),
  hq('jpmorgan-chase', 'JPMorgan Chase', 'JPM', 'New York, US', 40.7555, -73.9755),
  hq('circle-internet-group', 'Circle', 'CRCL', 'New York, US', 40.713, -74.0132),
  exchange(
    'spdr-s-p-500-etf-trust',
    'S&P 500 ETF',
    'SPY',
    'NYSE Arca, New York',
    40.7069,
    -74.0113,
  ),
  exchange('invesco-qqq-etf', 'Nasdaq-100 ETF', 'QQQ', 'Nasdaq, New York', 40.7563, -73.9864),
  hq('taiwan-semiconductor-manufacturing', 'TSMC', 'TSM', 'Hsinchu, TW', 24.7739, 121.011),
  hq('novo-nordisk', 'Novo Nordisk', 'NVO', 'Bagsværd, DK', 55.758, 12.456),
  hq('astrazeneca', 'AstraZeneca', 'AZN', 'Cambridge, GB', 52.1772, 0.1406),
];

/**
 * The single settlement node every arc runs to: the Solana Foundation in Zug. A visual anchor for
 * "these stocks trade on Solana", not a data point.
 */
export const SOLANA_NODE = { label: 'Solana', city: 'Zug, CH', lat: 47.1662, lng: 8.5155 } as const;

const BY_ID = new Map(HQ_LOCATIONS.map((location) => [location.assetId, location]));

export function hqLocationOf(assetId: string): HqLocation | null {
  return BY_ID.get(assetId) ?? null;
}

function hq(
  assetId: string,
  name: string,
  ticker: string,
  city: string,
  lat: number,
  lng: number,
): HqLocation {
  return { assetId, name, ticker, city, kind: 'hq', lat, lng };
}

function exchange(
  assetId: string,
  name: string,
  ticker: string,
  city: string,
  lat: number,
  lng: number,
): HqLocation {
  return { assetId, name, ticker, city, kind: 'exchange', lat, lng };
}

import { httpsImageUrl, type Command } from '@reiy/core';
import type { WatchlistAsset } from '@/features/deck/api';
import { rowToken } from '@/features/deck/markets';
import type { ScreenerRow } from './api';
import { HQ_LOCATIONS, hqLocationOf, type HqLocation } from './hq-locations';

/** Safety as far as the globe knows it without opening a stream per asset. */
export type GlobeSafety = 'alert' | 'ok' | 'unknown';

/** One row of the globe list and one pin (when it has a location). */
export interface GlobeAsset {
  id: string;
  name: string;
  ticker: string;
  image: string | null;
  location: HqLocation | null;
  /** Live token price from the Command Feed, else the screener's tokenized price. */
  priceUsd: number | null;
  /**
   * Premium of the best token over the last NYSE close: the Command Feed's, else the command
   * hub's watchlist (`GET /api/rwa/watchlist`).
   */
  premiumPct: number | null;
  /** 24h change of the tokenized price (screener), shown when there is no premium. */
  change24hPct: number | null;
  /** Tokens the feed named for this asset, e.g. `NVDAx`, with their mints. */
  tokens: { symbol: string; mint: string }[];
  /** The asset has a live command (its pin glows brighter). */
  hasCommand: boolean;
  safety: GlobeSafety;
}

/**
 * Merges the curated locations, the screener rows, the hub's watchlist and the live commands into
 * the globe's list: every located asset (names only when the screener failed), then assets the
 * feed names that have no location. Located assets run west to east, the order the arrow keys
 * follow. Live commands win over the watchlist, which wins over the screener.
 */
export function buildGlobeAssets(
  rows: readonly ScreenerRow[] | undefined,
  commands: readonly Command[],
  locations: readonly HqLocation[] = HQ_LOCATIONS,
  watchlist: readonly WatchlistAsset[] = [],
): GlobeAsset[] {
  const rowById = new Map((rows ?? []).map((row) => [row.id, row]));
  const watchById = new Map(watchlist.map((asset) => [asset.assetId, asset]));
  const commandsByAsset = new Map<string, Command[]>();
  for (const command of commands) {
    const list = commandsByAsset.get(command.assetId) ?? [];
    list.push(command);
    commandsByAsset.set(command.assetId, list);
  }

  const located = [...locations]
    .sort((a, b) => a.lng - b.lng)
    .map((location) =>
      toAsset(
        location.assetId,
        location,
        rowById.get(location.assetId),
        watchById.get(location.assetId),
        commandsByAsset,
      ),
    );
  const knownIds = new Set(locations.map((location) => location.assetId));
  const unlocated = [...commandsByAsset.keys()]
    .filter((id) => !knownIds.has(id))
    .map((id) =>
      toAsset(id, hqLocationOf(id), rowById.get(id), watchById.get(id), commandsByAsset),
    );
  return [...located, ...unlocated];
}

function toAsset(
  id: string,
  location: HqLocation | null,
  row: ScreenerRow | undefined,
  watched: WatchlistAsset | undefined,
  commandsByAsset: ReadonlyMap<string, Command[]>,
): GlobeAsset {
  const commands = commandsByAsset.get(id) ?? [];
  const priced = commands.find((command) => finite(command.metrics.priceUsd) !== null);
  const premium = commands.find((command) => finite(command.metrics.premiumPct) !== null);
  const first = commands[0];
  const tokens = uniqueTokens(commands);
  const market = row?.tokenized_market_data ?? null;
  const watchedToken = watched ? rowToken(watched) : null;

  return {
    id,
    name: location?.name ?? first?.assetName ?? row?.name ?? id,
    ticker: location?.ticker ?? row?.symbol?.toUpperCase() ?? tokens[0]?.symbol ?? id,
    image: httpsImageUrl(first?.assetImage) ?? httpsImageUrl(row?.image),
    location,
    priceUsd:
      finite(priced?.metrics.priceUsd) ??
      finite(watchedToken?.priceUsd) ??
      finite(market?.current_price),
    premiumPct: finite(premium?.metrics.premiumPct) ?? finite(watchedToken?.premiumPct),
    change24hPct: finite(market?.price_change_percentage_24h),
    tokens,
    hasCommand: commands.length > 0,
    safety: commands.some((command) => command.type === 'safety_alert')
      ? 'alert'
      : // The feed drops blocked tokens from every other command type (spec §8.1).
        commands.length > 0
        ? 'ok'
        : watchedToken?.safety
          ? watchedToken.safety.tradable
            ? 'ok'
            : 'alert'
          : 'unknown',
  };
}

function uniqueTokens(commands: readonly Command[]) {
  const seen = new Map<string, { symbol: string; mint: string }>();
  for (const { token } of commands) {
    if (!seen.has(token.mint)) seen.set(token.mint, { symbol: token.symbol, mint: token.mint });
  }
  return [...seen.values()];
}

/** Display only: prices are shown, never used for token amount math. */
function finite(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

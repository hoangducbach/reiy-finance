import type { BuyThresholds } from './constants.js';
import type { MarketSessionState, TokenSafetyReport } from '../types.js';

/** Command Feed types (spec §8, `apps/web/API.md` "Commands (Command Feed)"). */

export type CommandType = 'buy_below_reference' | 'off_hours_gap' | 'safety_alert' | 'take_profit';

export type CommandSeverity = 'info' | 'opportunity' | 'warning';

export interface CommandAction {
  kind: 'buy' | 'sell' | 'view';
  /** USD amount the order form is prefilled with, as a decimal string. Only on `buy`. */
  suggestedAmountUsd?: string;
}

/** Every number shown in a command's title comes from these metrics (spec §8.1). */
export interface CommandMetrics {
  priceUsd: number | null;
  referenceCloseUsd: number | null;
  /** `YYYY-MM-DD` of the NYSE close. */
  referenceDate: string | null;
  premiumPct: number | null;
  reserveUsd: number | null;
  session: MarketSessionState;
  /**
   * Buy commands only (spec §8.6): the largest order in USD whose estimated price impact is at
   * most `MAX_IMPACT_PCT`, rounded down to a friendly step. `null` without a reserve.
   */
  maxSizeUsd?: number | null;
  /** Buy commands only: estimated price impact in percent of the suggested order ($20). */
  impactAt20Pct?: number | null;
  /**
   * Buy commands only: how unusual today's discount is against the token's recent daily history;
   * `null` while there are fewer than `MIN_CONFIDENCE_SESSIONS` aligned sessions.
   */
  confidence?: SignalConfidence | null;
}

export type SignalConfidenceLevel = 'rare' | 'uncommon' | 'common';

/** Spec §8.6: today's discount against the token's own daily discounts of recent sessions. */
export interface SignalConfidence {
  level: SignalConfidenceLevel;
  /** `(mean − today) / std` of the premium: standard deviations deeper than usual. */
  sigma: number;
  /** Share (0–100) of past sessions whose discount was smaller than today's. */
  percentile: number;
  /** Aligned daily sessions in the history. */
  sessions: number;
  meanPremiumPct: number;
  stdPremiumPct: number;
}

export interface CommandToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
}

export interface Command {
  /** `${type}:${assetId}:${mint}` */
  id: string;
  type: CommandType;
  /** CoinGecko RWA id, e.g. `nvidia`. */
  assetId: string;
  assetName: string;
  /** Logo of the asset (CoinGecko `/rwas/{id}` image), an https URL; `null` when unknown. */
  assetImage: string | null;
  token: CommandToken;
  /** Plain-language sentence built from a template. */
  title: string;
  action: CommandAction;
  metrics: CommandMetrics;
  severity: CommandSeverity;
  /** ISO time of the last change to any visible field or metric. */
  updatedAt: string;
}

/** NYSE previous close of an asset. */
export interface ReferenceClose {
  closeUsd: number;
  /** `YYYY-MM-DD` */
  date: string;
}

/** One Solana token of an asset, as measured for one feed evaluation. */
export interface TokenSnapshot {
  mint: string;
  symbol: string;
  /** CoinGecko issuer id, e.g. `xstocks-ecosystem`. */
  issuerId: string | null;
  /** CoinGecko onchain USD price of one displayed token. */
  priceUsd: number | null;
  /** DEX reserve in USD (`include_total_reserve_in_usd`). */
  reserveUsd: number | null;
  /** Token2022SafetyGuard result; `null` while unknown, which never counts as tradable. */
  safety: TokenSafetyReport | null;
  /**
   * Unix seconds at which the pending Scaled UI multiplier takes effect, when known. Lets a
   * multiplier-window safety alert name the time trading resumes; without it the alert says
   * "shortly". Not part of {@link TokenSafetyReport}, so it is optional.
   */
  multiplierEffectiveAtSec?: number | null;
  /**
   * The token's daily premiums (percent) vs the NYSE close over recent sessions, oldest first
   * (spec §8.6). Absent or `null` while unknown, which leaves buy commands without a confidence.
   */
  premiumHistoryPct?: readonly number[] | null;
}

/** One watchlist asset with its Solana tokens and NYSE previous close. */
export interface AssetSnapshot {
  assetId: string;
  assetName: string;
  /** Stock ticker, e.g. `NVDA`. */
  ticker: string;
  /** Logo of the asset, an https URL (validated by the server); `null` when unknown. */
  assetImage: string | null;
  reference: ReferenceClose | null;
  tokens: TokenSnapshot[];
}

/** An RWA token the connected wallet holds. */
export interface HoldingSnapshot {
  mint: string;
  assetId: string;
  /** Unrealized PnL in percent; `null` when the cost basis is unknown. */
  unrealizedPnlPct: number | null;
}

/** A command currently in the feed and when it entered it. */
export interface CommandFeedEntry {
  command: Command;
  /** Epoch milliseconds when the command entered the feed (continuously shown since). */
  shownSinceMs: number;
}

/** Bookkeeping carried between evaluations for hysteresis and the minimum display time. */
export interface CommandFeedState {
  entries: readonly CommandFeedEntry[];
}

/**
 * Why a command is no longer valid (feed removals and `409 COMMAND_STALE`). `MARKET_OPEN`: the
 * NYSE is in its regular session, so the previous close is no longer the latest stock price and
 * `buy_below_reference` and `off_hours_gap` do not apply.
 */
export type CommandStaleReason =
  'TRIGGER_GONE' | 'TOKEN_BLOCKED' | 'NO_REFERENCE' | 'TOKEN_MISSING' | 'MARKET_OPEN';

/** Why a command left the feed. `RANKED_OUT`: higher-ranked commands took its slot. */
export type CommandRemovalReason = CommandStaleReason | 'RANKED_OUT';

export interface CommandRemoval {
  id: string;
  reason: CommandRemovalReason;
}

export type CommandValidity = { valid: true } | { valid: false; reason: CommandStaleReason };

export interface CommandFeedInput {
  assets: readonly AssetSnapshot[];
  session: MarketSessionState;
  holdings?: readonly HoldingSnapshot[];
  /** Epoch milliseconds. */
  now: number;
  previous: CommandFeedState;
  /**
   * Assets whose commands rank before every other command and always take a slot, even against
   * commands inside their minimum display time. Only the server's devnet demo asset uses it, so
   * the live pause demo is always on screen. Triggers, hysteresis and safety are unchanged.
   */
  featuredAssetIds?: readonly string[];
  /** Buy entry and exit thresholds; the spec's 0.8 % / 0.5 % when absent. */
  buyThresholds?: BuyThresholds;
}

export interface CommandFeedResult {
  /** Ranked, at most {@link MAX_FEED_COMMANDS}. */
  commands: Command[];
  state: CommandFeedState;
  /** New commands and commands whose visible fields or metrics changed. */
  upserts: Command[];
  removals: CommandRemoval[];
}

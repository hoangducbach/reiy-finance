import type { MarketSessionState } from '../types.js';
import {
  DEFAULT_BUY_THRESHOLDS,
  MIN_RESERVE_USD,
  OFF_HOURS_ENTER_PCT,
  OFF_HOURS_EXIT_PCT,
  SUGGESTED_BUY_USD,
  TAKE_PROFIT_PCT,
} from './constants.js';
import type { BuyThresholds } from './constants.js';
import { discountConfidence } from './confidence.js';
import { estimateBuyImpactPct, maxSizeForImpactUsd } from './sizing.js';
import {
  blockedAlertTitle,
  buyBelowReferenceTitle,
  multiplierAlertTitle,
  offHoursGapTitle,
  pausedAlertTitle,
  takeProfitTitle,
} from './templates.js';
import type {
  AssetSnapshot,
  Command,
  CommandAction,
  CommandSeverity,
  CommandType,
  CommandValidity,
  HoldingSnapshot,
  TokenSnapshot,
} from './types.js';

/**
 * Prices are floats, so `99.2 / 100 - 1` lands a hair away from -0.8%. Thresholds compare with
 * this tolerance so that a value equal to a threshold at display precision counts as reaching it.
 */
const THRESHOLD_EPSILON = 1e-9;

export type TriggerMode = 'enter' | 'exit';

/** `(priceUsd / closeUsd - 1) * 100`, or `null` when either price is missing or not positive. */
export function premiumPct(
  priceUsd: number | null | undefined,
  closeUsd: number | null | undefined,
): number | null {
  if (!isPositive(priceUsd) || !isPositive(closeUsd)) return null;
  return (priceUsd / closeUsd - 1) * 100;
}

export function commandId(type: CommandType, assetId: string, mint: string): string {
  return `${type}:${assetId}:${mint}`;
}

/** Tradable per the Token2022SafetyGuard. An unknown report (`null`) is not tradable. */
export function isTokenTradable(token: TokenSnapshot): boolean {
  return token.safety?.canTrade === true;
}

/** A confirmed block. An unknown report (`null`) is not a block, so it raises no alert. */
export function isTokenBlocked(token: TokenSnapshot): boolean {
  return token.safety?.canTrade === false;
}

/** Tradable, priced and deep enough to be shown as the way to buy an asset. */
export function isDisplayEligible(token: TokenSnapshot): boolean {
  return (
    isTokenTradable(token) &&
    isPositive(token.priceUsd) &&
    isFiniteNumber(token.reserveUsd) &&
    token.reserveUsd >= MIN_RESERVE_USD
  );
}

/**
 * The token a command shows for an asset: among display-eligible tokens, the cheapest against
 * the reference (lowest premium); ties go to the larger reserve, then the smaller mint so the
 * choice is deterministic. All tokens of an asset share one reference close, so the lowest
 * premium is the lowest price, which also works when the reference is missing.
 */
export function bestDisplayToken(asset: AssetSnapshot): TokenSnapshot | null {
  let best: TokenSnapshot | null = null;
  for (const token of asset.tokens) {
    if (!isDisplayEligible(token)) continue;
    if (best === null || compareDisplayTokens(token, best) < 0) best = token;
  }
  return best;
}

function compareDisplayTokens(a: TokenSnapshot, b: TokenSnapshot): number {
  // Both are display-eligible, so price and reserve are numbers.
  const byPrice = (a.priceUsd ?? 0) - (b.priceUsd ?? 0);
  if (byPrice !== 0) return byPrice;
  const byReserve = (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0);
  if (byReserve !== 0) return byReserve;
  return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
}

export function findToken(
  asset: AssetSnapshot | null | undefined,
  mint: string,
): TokenSnapshot | null {
  return asset?.tokens.find((token) => token.mint === mint) ?? null;
}

/**
 * Re-checks a command against fresh data with the exit thresholds (the `prepare` check, spec
 * §8.4). A blocked token invalidates every command except its safety alert.
 */
export function isCommandStillValid(
  command: Command,
  freshAsset: AssetSnapshot | null | undefined,
  session: MarketSessionState,
  holdings: readonly HoldingSnapshot[] = [],
  buyThresholds: BuyThresholds = DEFAULT_BUY_THRESHOLDS,
): CommandValidity {
  return evaluateTrigger(
    command.type,
    freshAsset,
    command.token.mint,
    session,
    holdings,
    'exit',
    buyThresholds,
  );
}

/** Whether the trigger of `type` holds for one token of an asset. */
export function evaluateTrigger(
  type: CommandType,
  asset: AssetSnapshot | null | undefined,
  mint: string,
  session: MarketSessionState,
  holdings: readonly HoldingSnapshot[],
  mode: TriggerMode,
  buyThresholds: BuyThresholds = DEFAULT_BUY_THRESHOLDS,
): CommandValidity {
  const token = findToken(asset, mint);
  if (asset == null || token === null) return stale('TOKEN_MISSING');

  if (type === 'safety_alert') {
    return isTokenBlocked(token) ? { valid: true } : stale('TRIGGER_GONE');
  }
  if (!isTokenTradable(token)) return stale('TOKEN_BLOCKED');

  if (type === 'take_profit') {
    const holding = holdings.find((h) => h.mint === mint && h.assetId === asset.assetId);
    const pnl = holding?.unrealizedPnlPct;
    return isFiniteNumber(pnl) && reaches(pnl, TAKE_PROFIT_PCT)
      ? { valid: true }
      : stale('TRIGGER_GONE');
  }

  // The reference is the NYSE previous close. During the regular session the stock trades live,
  // so a gap to yesterday's close mostly means the stock itself moved today: not a discount.
  if (session === 'REGULAR') return stale('MARKET_OPEN');
  if (asset.reference === null) return stale('NO_REFERENCE');
  if (!isDisplayEligible(token)) return stale('TRIGGER_GONE');
  const premium = premiumPct(token.priceUsd, asset.reference.closeUsd);
  if (premium === null) return stale('NO_REFERENCE');

  if (type === 'buy_below_reference') {
    const threshold = mode === 'enter' ? buyThresholds.enterPct : buyThresholds.exitPct;
    return reaches(-premium, threshold) ? { valid: true } : stale('TRIGGER_GONE');
  }

  // off_hours_gap: premiums only. A discount of 1.5% is past the buy threshold too, so the buy
  // command covers it and an asset never gets two commands for the same gap.
  const threshold = mode === 'enter' ? OFF_HOURS_ENTER_PCT : OFF_HOURS_EXIT_PCT;
  return reaches(premium, threshold) ? { valid: true } : stale('TRIGGER_GONE');
}

const SEVERITY: Readonly<Record<CommandType, CommandSeverity>> = {
  buy_below_reference: 'opportunity',
  off_hours_gap: 'info',
  safety_alert: 'warning',
  take_profit: 'opportunity',
};

/**
 * Builds a command from one snapshot, so its title and metrics agree. `pnlPct` is required for
 * `take_profit`.
 */
export function buildCommand(p: {
  type: CommandType;
  asset: AssetSnapshot;
  token: TokenSnapshot;
  session: MarketSessionState;
  updatedAt: string;
  pnlPct?: number;
}): Command {
  const { type, asset, token, session } = p;
  const reference = asset.reference;
  const premium = premiumPct(token.priceUsd, reference?.closeUsd);
  return {
    id: commandId(type, asset.assetId, token.mint),
    type,
    assetId: asset.assetId,
    assetName: asset.assetName,
    assetImage: asset.assetImage,
    token: { mint: token.mint, symbol: token.symbol, issuerId: token.issuerId },
    title: titleFor(p, premium),
    action: actionFor(type),
    metrics: {
      priceUsd: token.priceUsd,
      referenceCloseUsd: reference?.closeUsd ?? null,
      referenceDate: reference?.date ?? null,
      premiumPct: premium,
      reserveUsd: token.reserveUsd,
      session,
      ...(type === 'buy_below_reference' && buySignals(token, premium)),
    },
    severity: SEVERITY[type],
    updatedAt: p.updatedAt,
  };
}

/** Sizing and confidence of a buy command (spec §8.6). */
function buySignals(
  token: TokenSnapshot,
  premium: number | null,
): Pick<Command['metrics'], 'maxSizeUsd' | 'impactAt20Pct' | 'confidence'> {
  return {
    maxSizeUsd: maxSizeForImpactUsd(token.reserveUsd),
    impactAt20Pct: estimateBuyImpactPct(Number(SUGGESTED_BUY_USD), token.reserveUsd),
    confidence: discountConfidence(premium, token.premiumHistoryPct),
  };
}

function titleFor(
  p: { type: CommandType; asset: AssetSnapshot; token: TokenSnapshot; pnlPct?: number },
  premium: number | null,
): string {
  const { asset, token } = p;
  switch (p.type) {
    case 'buy_below_reference':
      return buyBelowReferenceTitle({
        assetName: asset.assetName,
        discountPct: -(premium ?? 0),
        referenceDate: asset.reference?.date ?? '',
        tokenSymbol: token.symbol,
      });
    case 'off_hours_gap':
      return offHoursGapTitle({ assetName: asset.assetName, premiumPct: premium ?? 0 });
    case 'take_profit':
      return takeProfitTitle({ assetName: asset.assetName, pnlPct: p.pnlPct ?? 0 });
    case 'safety_alert':
      return safetyTitle(token);
  }
}

function safetyTitle(token: TokenSnapshot): string {
  const safety = token.safety;
  const reason =
    safety?.blockReason ??
    (safety?.isPaused
      ? 'MINT_PAUSED_BY_ISSUER'
      : safety?.inMultiplierTransitionWindow
        ? 'MULTIPLIER_TRANSITION_WINDOW'
        : undefined);
  if (reason === 'MINT_PAUSED_BY_ISSUER') return pausedAlertTitle(token.symbol);
  if (reason === 'MULTIPLIER_TRANSITION_WINDOW') {
    return multiplierAlertTitle(token.symbol, token.multiplierEffectiveAtSec);
  }
  return blockedAlertTitle(token.symbol);
}

function actionFor(type: CommandType): CommandAction {
  switch (type) {
    case 'buy_below_reference':
      return { kind: 'buy', suggestedAmountUsd: SUGGESTED_BUY_USD };
    case 'take_profit':
      return { kind: 'sell' };
    case 'off_hours_gap':
    case 'safety_alert':
      return { kind: 'view' };
  }
}

function reaches(value: number, threshold: number): boolean {
  return value >= threshold - THRESHOLD_EPSILON;
}

function stale(reason: Exclude<CommandValidity, { valid: true }>['reason']): CommandValidity {
  return { valid: false, reason };
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositive(value: number | null | undefined): value is number {
  return isFiniteNumber(value) && value > 0;
}

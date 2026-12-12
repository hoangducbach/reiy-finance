import { DEFAULT_BUY_THRESHOLDS, MAX_FEED_COMMANDS, MIN_DISPLAY_MS } from './constants.js';
import {
  bestDisplayToken,
  buildCommand,
  evaluateTrigger,
  findToken,
  isCommandStillValid,
  isTokenBlocked,
} from './triggers.js';
import type {
  AssetSnapshot,
  Command,
  CommandFeedEntry,
  CommandFeedInput,
  CommandFeedResult,
  CommandRemoval,
  CommandStaleReason,
  CommandType,
  HoldingSnapshot,
  SignalConfidence,
  TokenSnapshot,
} from './types.js';

/** Stale reasons that end a command inside its minimum display time. */
const LEAVES_AT_ONCE: ReadonlySet<CommandStaleReason> = new Set(['TOKEN_BLOCKED', 'MARKET_OPEN']);

interface Candidate {
  command: Command;
  /** Set for commands already in the feed. */
  shownSinceMs?: number;
}

/**
 * Recomputes the Command Feed from one snapshot (spec §8.3).
 *
 * Lifecycle of a command already in the feed:
 * - Its trigger still holds with the exit threshold: it stays, refreshed from the snapshot.
 * - Its token became blocked (any type but `safety_alert`): it leaves at once, even inside the
 *   minimum display time. Safety overrides stability.
 * - The NYSE regular session started (`MARKET_OPEN`, `buy_below_reference` and `off_hours_gap`):
 *   it leaves at once too. Its gap to the previous close stops meaning a discount at the open, so
 *   keeping it for the rest of its minimum display time would show a misleading command.
 * - Otherwise, inside {@link MIN_DISPLAY_MS}: it stays unchanged, with its last metrics.
 * - Otherwise it leaves with the stale reason.
 *
 * New commands need the enter thresholds. An asset has at most one `buy_below_reference` and one
 * `off_hours_gap`: while one is in the feed (even for another token) no new one is added, so a
 * shown command is not replaced by a slightly better token.
 *
 * Ranking, best first:
 * 0. Any command of an asset in `featuredAssetIds` (the devnet demo asset), by the rules below.
 * 1. `safety_alert` for a token in `holdings`.
 * 2. `take_profit`: it is about the user's own position and has no premium to score.
 * 3. `buy_below_reference` and `off_hours_gap` by `|premiumPct| * log10(max(reserveUsd, 10))`.
 * 4. `safety_alert` for tokens not held: they rank after every scored command and fill any slot
 *    left.
 * Equal scores break on the confidence (spec §8.6: the larger `sigma` first, a command without
 * one last), then on the id. Confidence never moves a command across tiers or past a higher
 * score: it only orders exact ties. Selection for the {@link MAX_FEED_COMMANDS} slots takes ranks 0 and 1
 * first, then commands still inside their minimum display time, then the rest in rank order; the
 * selected commands are returned in rank order.
 */
export function evaluateCommandFeed(input: CommandFeedInput): CommandFeedResult {
  const { assets, session, now, previous } = input;
  const holdings = input.holdings ?? [];
  const buyThresholds = input.buyThresholds ?? DEFAULT_BUY_THRESHOLDS;
  const updatedAt = new Date(now).toISOString();
  const assetsById = new Map(assets.map((asset) => [asset.assetId, asset]));
  const heldMints = new Set(holdings.map((holding) => holding.mint));
  const featured = new Set(input.featuredAssetIds ?? []);
  const rank = (command: Command): number =>
    featured.has(command.assetId)
      ? rankTier(command, heldMints) - FEATURED_TIER_OFFSET
      : rankTier(command, heldMints);

  const candidates = new Map<string, Candidate>();
  const staleReasons = new Map<string, CommandStaleReason>();
  const previousById = new Map<string, CommandFeedEntry>();

  for (const entry of previous.entries) {
    const prev = entry.command;
    previousById.set(prev.id, entry);
    const asset = assetsById.get(prev.assetId);
    const token = findToken(asset, prev.token.mint);
    const validity = isCommandStillValid(prev, asset, session, holdings, buyThresholds);
    if (validity.valid && asset !== undefined && token !== null) {
      const fresh = build(prev.type, asset, token, holdings, session, updatedAt);
      candidates.set(prev.id, {
        command: sameContent(prev, fresh) ? prev : fresh,
        shownSinceMs: entry.shownSinceMs,
      });
    } else if (
      !validity.valid &&
      !LEAVES_AT_ONCE.has(validity.reason) &&
      now - entry.shownSinceMs < MIN_DISPLAY_MS
    ) {
      candidates.set(prev.id, { command: prev, shownSinceMs: entry.shownSinceMs });
    } else {
      staleReasons.set(prev.id, validity.valid ? 'TOKEN_MISSING' : validity.reason);
    }
  }

  const add = (type: CommandType, asset: AssetSnapshot, token: TokenSnapshot): void => {
    const command = build(type, asset, token, holdings, session, updatedAt);
    if (candidates.has(command.id)) return;
    candidates.set(command.id, { command });
    staleReasons.delete(command.id);
  };
  const hasCommand = (type: CommandType, assetId: string): boolean =>
    [...candidates.values()].some((c) => c.command.type === type && c.command.assetId === assetId);
  const enters = (type: CommandType, asset: AssetSnapshot, mint: string): boolean =>
    evaluateTrigger(type, asset, mint, session, holdings, 'enter', buyThresholds).valid;

  for (const asset of assets) {
    for (const token of asset.tokens) {
      if (isTokenBlocked(token)) add('safety_alert', asset, token);
    }
    const best = bestDisplayToken(asset);
    if (best === null) continue;
    for (const type of ['buy_below_reference', 'off_hours_gap'] as const) {
      if (!hasCommand(type, asset.assetId) && enters(type, asset, best.mint)) {
        add(type, asset, best);
      }
    }
  }
  for (const holding of holdings) {
    const asset = assetsById.get(holding.assetId);
    const token = findToken(asset, holding.mint);
    if (asset !== undefined && token !== null && enters('take_profit', asset, token.mint)) {
      add('take_profit', asset, token);
    }
  }

  const ranked = [...candidates.values()].sort((a, b) => compareRank(a.command, b.command, rank));
  const pinned = (c: Candidate): boolean =>
    c.shownSinceMs !== undefined && now - c.shownSinceMs < MIN_DISPLAY_MS;
  const selected = new Set<Candidate>();
  for (const pass of [(c: Candidate) => rank(c.command) <= 0, pinned, () => true]) {
    for (const candidate of ranked) {
      if (selected.size >= MAX_FEED_COMMANDS) break;
      if (pass(candidate)) selected.add(candidate);
    }
  }
  const shown = ranked.filter((candidate) => selected.has(candidate));

  const shownIds = new Set(shown.map((c) => c.command.id));
  const removals: CommandRemoval[] = previous.entries
    .filter((entry) => !shownIds.has(entry.command.id))
    .map((entry) => ({
      id: entry.command.id,
      reason: staleReasons.get(entry.command.id) ?? 'RANKED_OUT',
    }));
  const upserts = shown
    .filter((c) => previousById.get(c.command.id)?.command !== c.command)
    .map((c) => c.command);

  return {
    commands: shown.map((c) => c.command),
    state: {
      entries: shown.map((c) => ({ command: c.command, shownSinceMs: c.shownSinceMs ?? now })),
    },
    upserts,
    removals,
  };
}

function build(
  type: CommandType,
  asset: AssetSnapshot,
  token: TokenSnapshot,
  holdings: readonly HoldingSnapshot[],
  session: CommandFeedInput['session'],
  updatedAt: string,
): Command {
  const pnlPct =
    holdings.find((h) => h.mint === token.mint && h.assetId === asset.assetId)?.unrealizedPnlPct ??
    undefined;
  return buildCommand({ type, asset, token, session, updatedAt, pnlPct });
}

/** Moves featured commands below tier 0 while keeping their order among themselves. */
const FEATURED_TIER_OFFSET = 10;

function rankTier(command: Command, heldMints: ReadonlySet<string>): number {
  switch (command.type) {
    case 'safety_alert':
      return heldMints.has(command.token.mint) ? 0 : 3;
    case 'take_profit':
      return 1;
    case 'buy_below_reference':
    case 'off_hours_gap':
      return 2;
  }
}

/** `|premiumPct| * log10(max(reserveUsd, 10))`; a missing value scores as 0 premium or $10. */
export function commandScore(command: Command): number {
  const { premiumPct, reserveUsd } = command.metrics;
  return Math.abs(premiumPct ?? 0) * Math.log10(Math.max(reserveUsd ?? 0, 10));
}

/** A command without confidence sorts after one with any confidence. */
function confidenceSigma(command: Command): number {
  return command.metrics.confidence?.sigma ?? -Infinity;
}

function compareRank(a: Command, b: Command, rank: (command: Command) => number): number {
  const byTier = rank(a) - rank(b);
  if (byTier !== 0) return byTier;
  if (a.type === 'buy_below_reference' || a.type === 'off_hours_gap') {
    const byScore = commandScore(b) - commandScore(a);
    if (byScore !== 0) return byScore;
    // Tie-break only (spec §8.6): a rarer discount first. Never outranks safety or the score.
    const sigmaA = confidenceSigma(a);
    const sigmaB = confidenceSigma(b);
    if (sigmaA !== sigmaB) return sigmaB > sigmaA ? 1 : -1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Equal in every visible field and metric; `updatedAt` is ignored. */
function sameContent(a: Command, b: Command): boolean {
  return (
    a.id === b.id &&
    a.type === b.type &&
    a.assetId === b.assetId &&
    a.assetName === b.assetName &&
    a.assetImage === b.assetImage &&
    a.token.mint === b.token.mint &&
    a.token.symbol === b.token.symbol &&
    a.token.issuerId === b.token.issuerId &&
    a.title === b.title &&
    a.action.kind === b.action.kind &&
    a.action.suggestedAmountUsd === b.action.suggestedAmountUsd &&
    a.severity === b.severity &&
    a.metrics.priceUsd === b.metrics.priceUsd &&
    a.metrics.referenceCloseUsd === b.metrics.referenceCloseUsd &&
    a.metrics.referenceDate === b.metrics.referenceDate &&
    a.metrics.premiumPct === b.metrics.premiumPct &&
    a.metrics.reserveUsd === b.metrics.reserveUsd &&
    a.metrics.session === b.metrics.session &&
    a.metrics.maxSizeUsd === b.metrics.maxSizeUsd &&
    a.metrics.impactAt20Pct === b.metrics.impactAt20Pct &&
    sameConfidence(a.metrics.confidence, b.metrics.confidence)
  );
}

function sameConfidence(
  a: SignalConfidence | null | undefined,
  b: SignalConfidence | null | undefined,
) {
  if (a == null || b == null) return (a ?? null) === (b ?? null);
  return (
    a.level === b.level &&
    a.sigma === b.sigma &&
    a.percentile === b.percentile &&
    a.sessions === b.sessions &&
    a.meanPremiumPct === b.meanPremiumPct &&
    a.stdPremiumPct === b.stdPremiumPct
  );
}

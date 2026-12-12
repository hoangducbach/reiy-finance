import { COINGECKO_ATTRIBUTION, isSolanaAddress } from '@reiy/coingecko';
import {
  ISSUER_ID_PATTERN,
  bestDisplayToken,
  buildCommand,
  chooseBestQuote,
  explainChoice,
  findToken,
  buyThresholdsFor,
  isCommandStillValid,
  resolveIssuer,
} from '@reiy/core';
import type {
  AssetSnapshot,
  Command,
  CommandStaleReason,
  CommandType,
  HoldingSnapshot,
  Issuer,
  TokenSafetyReport,
  TokenSnapshot,
} from '@reiy/core';
import type { JupiterOrder } from '@reiy/jupiter';
import { classifyMarketSession } from '@reiy/reference-price';
import { inspectRwaMintSafety } from '@reiy/solana';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import {
  assertCanPayFees,
  assertTradable,
  assertUsdcBalance,
  buyRawAmount,
  heldRawBalance,
  orderNotBuildableError,
  requestSwapOrder,
  swapQuoteBodySchema,
  swapQuoteData,
} from '@/server/handlers/swap/quote';
import type { SwapQuoteData } from '@/server/handlers/swap/quote';
import { noStoreDataResponse, parseJsonBody, solanaAddress } from '@/server/handlers/swap/shared';
import { ApiError } from '@/server/http';
import { DEMO_NOT_BUYABLE_MESSAGE, isDemoAssetId } from './demo';
import { loadWalletPositions, toHoldings } from './holdings';
import type { CommandAssetView, CommandHub } from './hub';
import { loadReference, parseUsd, toAssetSnapshot } from './snapshot';
import { toWatchlistAsset } from './watchlist';

export type CommandPrepareDeps = Pick<
  ServerDeps,
  'coingecko' | 'jupiter' | 'solana' | 'referencePrice' | 'now'
> &
  // The feed's buy thresholds, so a re-check uses the same exit as the hub that showed it.
  Partial<Pick<ServerDeps, 'config'>>;

/** `null` when no hub runs in this process (tests, cold start). */
export type CommandAssetSource = () => Pick<CommandHub, 'peekAsset'> | null;

const COMMAND_ID =
  /^(buy_below_reference|off_hours_gap|safety_alert|take_profit):([a-z0-9][a-z0-9._-]{0,199}):([1-9A-HJ-NP-Za-km-z]{32,44})$/i;

export interface ParsedCommandId {
  id: string;
  type: CommandType;
  assetId: string;
  mint: string;
}

export const commandPrepareBodySchema = z.strictObject({
  commandId: z
    .string()
    .max(300)
    .transform((id, ctx): ParsedCommandId => {
      const match = COMMAND_ID.exec(id);
      const [, type, assetId, mint] = match ?? [];
      if (type === undefined || assetId === undefined || !isSolanaAddress(mint)) {
        ctx.addIssue({ code: 'custom', message: 'must be a command id `{type}:{assetId}:{mint}`' });
        return z.NEVER;
      }
      return { id, type: type as CommandType, assetId, mint };
    }),
  /** USDC for buy commands (same rules as `POST /api/swap/quote`). Sell commands ignore it. */
  amount: swapQuoteBodySchema.shape.amount.optional(),
  taker: solanaAddress,
});

/** What picking each command type does (spec §8.3). `view` commands have no order. */
const ACTION_KIND: Readonly<Record<CommandType, 'buy' | 'sell' | 'view'>> = {
  buy_below_reference: 'buy',
  take_profit: 'sell',
  off_hours_gap: 'view',
  safety_alert: 'view',
};

const STALE_MESSAGES: Readonly<Record<CommandStaleReason, string>> = {
  TRIGGER_GONE: 'The market moved: this command no longer holds',
  TOKEN_BLOCKED: 'The token is blocked by the safety check',
  NO_REFERENCE: 'The NYSE reference close is not available right now',
  TOKEN_MISSING: 'The token is no longer listed for this asset',
  MARKET_OPEN: 'The US market is open: buy commands return when it closes',
};

/** Why a token was quoted but not chosen without shares to compare. */
export type QuoteSkipReason = 'ORDER_NOT_BUILDABLE' | 'QUOTE_FAILED';

export interface PreparedToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
}

export interface PreparedChoice extends PreparedToken {
  /** Displayed shares bought (buy) or sold (sell), rounded down, as a decimal string. */
  shares: string;
  /** Jupiter `outAmount` in raw base units. */
  outAmount: string;
}

export interface PreparedAlternative extends PreparedToken {
  shares: string | null;
  /** How many percent more shares the chosen token gives; `null` when skipped. */
  chosenAdvantagePct: number | null;
  skipReason: QuoteSkipReason | null;
}

export type CommandPrepareData = SwapQuoteData & {
  commandId: string;
  chosen: PreparedChoice;
  alternatives: PreparedAlternative[];
  /** Templated sentence (`explainChoice`) for buy commands; `null` for sells. */
  explanation: string | null;
};

function issuerOf(issuerId: string | null): Issuer {
  return issuerId !== null && ISSUER_ID_PATTERN.test(issuerId) ? resolveIssuer(issuerId) : 'other';
}

function tokenInfo(token: TokenSnapshot): PreparedToken {
  return { mint: token.mint, symbol: token.symbol, issuerId: token.issuerId };
}

/** A fresh snapshot of one asset from REST data, for when the hub does not watch it. */
async function loadAssetView(deps: CommandPrepareDeps, assetId: string): Promise<CommandAssetView> {
  const session = classifyMarketSession(new Date(deps.now()));
  const detail = await deps.coingecko.rwaDetail(assetId);
  const asset = toWatchlistAsset(detail);
  if (asset === null) {
    return {
      session,
      asset: {
        assetId,
        assetName: detail.name,
        ticker: detail.symbol.toUpperCase(),
        assetImage: null,
        reference: null,
        tokens: [],
      },
    };
  }
  const [prices, reference] = await Promise.all([
    deps.coingecko.onchainTokenPrices(asset.tokens.map((token) => token.mint)),
    loadReference(deps.referencePrice, asset.ticker),
  ]);
  return {
    session,
    asset: toAssetSnapshot(asset, reference, {
      priceUsd: (mint) => {
        const price = parseUsd(prices.token_prices[mint]);
        return price !== null && price > 0 ? price : null;
      },
      reserveUsd: (mint) => parseUsd(prices.total_reserve_in_usd[mint]),
      safety: () => null,
    }),
  };
}

/**
 * Replaces every token's safety report with a fresh Token2022SafetyGuard read (never cached), so
 * the validity check and the quotes see the mint as it is now. A failed read of the command's
 * own token fails the request; other tokens without a report are simply not tradable.
 */
async function withFreshSafety(
  deps: CommandPrepareDeps,
  asset: AssetSnapshot,
  commandMint: string,
): Promise<AssetSnapshot> {
  const results = await Promise.allSettled(
    asset.tokens.map((token) => inspectRwaMintSafety(deps.solana, token.mint, deps.now)),
  );
  const tokens = asset.tokens.map((token, index): TokenSnapshot => {
    const result = results[index];
    if (result?.status === 'fulfilled') return { ...token, safety: result.value };
    if (token.mint === commandMint) throw result?.reason;
    return { ...token, safety: null };
  });
  return { ...asset, tokens };
}

async function takerHoldings(
  deps: CommandPrepareDeps,
  taker: string,
  asset: AssetSnapshot,
): Promise<HoldingSnapshot[]> {
  const positions = await loadWalletPositions(deps.coingecko, taker);
  return toHoldings(
    positions,
    (mint) => (findToken(asset, mint) !== null ? asset.assetId : null),
    (mint) => findToken(asset, mint)?.priceUsd ?? null,
  );
}

function staleError(reason: CommandStaleReason, current: Command | null): ApiError {
  return new ApiError(409, 'COMMAND_STALE', STALE_MESSAGES[reason], {
    reason,
    current,
    attribution: COINGECKO_ATTRIBUTION,
  });
}

/** The command's token first, then the best other display-eligible token of the asset. */
function buyCandidates(asset: AssetSnapshot, commandToken: TokenSnapshot): TokenSnapshot[] {
  const other = bestDisplayToken({
    ...asset,
    tokens: asset.tokens.filter((token) => token.mint !== commandToken.mint),
  });
  return other === null ? [commandToken] : [commandToken, other];
}

type QuoteOutcome =
  | { token: TokenSnapshot; safety: TokenSafetyReport; order: JupiterOrder }
  | { token: TokenSnapshot; error: unknown };

async function prepareBuy(
  deps: CommandPrepareDeps,
  parsed: ParsedCommandId,
  asset: AssetSnapshot,
  commandToken: TokenSnapshot,
  amount: string,
  rawAmount: bigint,
  taker: string,
): Promise<CommandPrepareData> {
  // One USDC read covers every candidate: they all spend the same amount.
  await assertUsdcBalance(deps, taker, rawAmount);
  // Same USDC amount for every candidate, in parallel. No slippageBps, referral or router
  // exclusion: this is the in-app path, executed through POST /api/swap/execute.
  const outcomes = await Promise.all(
    buyCandidates(asset, commandToken).map(async (token): Promise<QuoteOutcome> => {
      try {
        // Candidates are tradable, so their fresh report is set.
        const safety = token.safety as TokenSafetyReport;
        const order = await requestSwapOrder(deps, {
          issuer: issuerOf(token.issuerId),
          side: 'buy',
          rwaMint: token.mint,
          rawAmount,
          taker,
        });
        return { token, safety, order };
      } catch (error) {
        return { token, error };
      }
    }),
  );

  const quoted = outcomes.flatMap((outcome) =>
    'order' in outcome && outcome.order.transaction !== null ? [outcome] : [],
  );
  if (quoted.length === 0) {
    // Answer like POST /api/swap/quote would for the command's own token.
    const own = outcomes[0];
    if (own !== undefined && 'error' in own) throw own.error;
    if (own !== undefined) throw orderNotBuildableError(own.order);
    throw new ApiError(422, 'ORDER_NOT_BUILDABLE', 'No transaction could be built for this quote');
  }

  const choice = chooseBestQuote(
    quoted.map((outcome) => ({
      mint: outcome.token.mint,
      outRawAmount: outcome.order.outAmount,
      decimals: outcome.safety.decimals,
      activeMultiplier: outcome.safety.activeMultiplier,
      outcome,
    })),
  );
  const chosen = choice.chosen.outcome;
  // The guard ran on every candidate moments ago; check the winner's report once more.
  assertTradable(chosen.safety);

  const scoredAlternatives = choice.candidates.filter((c) => c.outcome !== chosen);
  const alternatives: PreparedAlternative[] = [
    ...scoredAlternatives.map((c) => ({
      ...tokenInfo(c.outcome.token),
      shares: c.shares,
      chosenAdvantagePct: c.chosenAdvantagePct,
      skipReason: null,
    })),
    ...outcomes
      .filter((outcome) => !quoted.some((q) => q === outcome))
      .map((outcome) => ({
        ...tokenInfo(outcome.token),
        shares: null,
        chosenAdvantagePct: null,
        skipReason: ('error' in outcome
          ? 'QUOTE_FAILED'
          : 'ORDER_NOT_BUILDABLE') as QuoteSkipReason,
      })),
  ];

  let runnerUp: { symbol: string; chosenAdvantagePct: number } | null = null;
  for (const candidate of scoredAlternatives) {
    const advantage = candidate.chosenAdvantagePct;
    if (advantage === null) continue;
    if (runnerUp === null || advantage < runnerUp.chosenAdvantagePct) {
      runnerUp = { symbol: candidate.outcome.token.symbol, chosenAdvantagePct: advantage };
    }
  }

  const quote = swapQuoteData(chosen.order, taker, chosen.safety);
  await assertCanPayFees(deps, chosen.order, taker);

  return {
    ...quote,
    commandId: parsed.id,
    chosen: {
      ...tokenInfo(chosen.token),
      shares: choice.chosen.shares,
      outAmount: chosen.order.outAmount,
    },
    alternatives,
    explanation: explainChoice({
      assetName: asset.assetName,
      amountUsd: amount,
      chosenSymbol: chosen.token.symbol,
      runnerUp,
    }),
  };
}

/**
 * Sells half of the raw balance of the taker's associated token account. Halving the raw amount
 * with bigint division rounds down and can never exceed the balance, which is what
 * `computeSafeSellRawAmount` guarantees for typed amounts, without a float round trip.
 */
async function prepareSell(
  deps: CommandPrepareDeps,
  parsed: ParsedCommandId,
  token: TokenSnapshot,
  taker: string,
): Promise<CommandPrepareData> {
  const safety = token.safety as TokenSafetyReport;
  assertTradable(safety);
  const rawBalance = await heldRawBalance(deps, taker, token.mint, safety);
  const rawAmount = rawBalance / 2n;
  if (rawAmount === 0n) {
    throw new ApiError(400, 'BAD_REQUEST', 'The position is too small to sell half of it');
  }
  const order = await requestSwapOrder(deps, {
    issuer: issuerOf(token.issuerId),
    side: 'sell',
    rwaMint: token.mint,
    rawAmount,
    taker,
  });
  const data = swapQuoteData(order, taker, safety);
  await assertCanPayFees(deps, order, taker);
  // Displayed shares of the raw amount sold, with the token's decimals and active multiplier.
  const { shares } = chooseBestQuote([
    {
      mint: token.mint,
      outRawAmount: rawAmount.toString(),
      decimals: safety.decimals,
      activeMultiplier: safety.activeMultiplier,
    },
  ]).chosen;
  return {
    ...data,
    commandId: parsed.id,
    chosen: { ...tokenInfo(token), shares, outAmount: order.outAmount },
    alternatives: [],
    explanation: null,
  };
}

/**
 * `POST /api/commands/prepare` (spec §8.4): re-checks a picked command against fresh data and
 * builds its order. See API.md, "Commands (Command Feed)".
 *
 * - Commands of the devnet demo asset (`reiy-demo`) can never be bought: `400`, before any
 *   upstream call.
 * - `view` commands (`off_hours_gap`, `safety_alert`) have no order: `400`.
 * - A command that no longer holds: `409 COMMAND_STALE` with `{ reason, current }`.
 * - Buy: quotes the command's token and the best other display-eligible token of the asset for
 *   the same USDC amount and returns the order of the one that gives the most shares.
 * - Sell (`take_profit`): sells half of the taker's position.
 * - Wallet checks, so the wallet is never asked to sign what it cannot pay for: a buy reads the
 *   USDC balance once before any quote, a sell needs a non-empty account (both
 *   `422 INSUFFICIENT_FUNDS`), and a chosen order that is not gasless needs
 *   `MIN_SOL_FOR_FEES_LAMPORTS` (`422 INSUFFICIENT_SOL_FOR_GAS`).
 */
export async function handleCommandPrepare(
  request: Request,
  deps: CommandPrepareDeps,
  getHub: CommandAssetSource = () => null,
): Promise<Response> {
  const body = await parseJsonBody(request, commandPrepareBodySchema);
  const parsed = body.commandId;
  if (isDemoAssetId(parsed.assetId)) {
    throw new ApiError(400, 'BAD_REQUEST', DEMO_NOT_BUYABLE_MESSAGE);
  }
  const kind = ACTION_KIND[parsed.type];
  if (kind === 'view') {
    throw new ApiError(400, 'BAD_REQUEST', 'This command only explains; it has no order');
  }
  let rawBuy: bigint | null = null;
  if (kind === 'buy') {
    if (body.amount === undefined) {
      throw new ApiError(400, 'BAD_REQUEST', 'amount is required for a buy command');
    }
    rawBuy = buyRawAmount(body.amount);
  }

  const view = getHub()?.peekAsset(parsed.assetId) ?? (await loadAssetView(deps, parsed.assetId));
  const asset = await withFreshSafety(deps, view.asset, parsed.mint);
  const holdings = kind === 'sell' ? await takerHoldings(deps, body.taker, asset) : [];

  const token = findToken(asset, parsed.mint);
  if (token === null) throw staleError('TOKEN_MISSING', null);
  const pnlPct = holdings.find((h) => h.mint === token.mint)?.unrealizedPnlPct ?? null;
  // The command as fresh data shows it: what `409 COMMAND_STALE` reports as `current`.
  const command = buildCommand({
    type: parsed.type,
    asset,
    token,
    session: view.session,
    updatedAt: new Date(deps.now()).toISOString(),
    ...(pnlPct !== null && { pnlPct }),
  });
  const validity = isCommandStillValid(
    command,
    asset,
    view.session,
    holdings,
    buyThresholdsFor(deps.config?.commands?.buyEnterDiscountPct),
  );
  if (!validity.valid) {
    // A take-profit without a known PnL would show a made-up number in its title.
    const unknownPnl = parsed.type === 'take_profit' && pnlPct === null;
    throw staleError(validity.reason, unknownPnl ? null : command);
  }

  const data =
    rawBuy !== null && body.amount !== undefined
      ? await prepareBuy(deps, parsed, asset, token, body.amount, rawBuy, body.taker)
      : await prepareSell(deps, parsed, token, body.taker);
  return noStoreDataResponse(data);
}

/**
 * Command Feed (spec §8, API.md "Commands (Command Feed)"). The mock market has one opportunity:
 * the S&P 500 ETF's xStock trades at $594 against a $600 NYSE close (Marketstack mock), 1% below,
 * with a $5M reserve. Paused Corp's paused mint adds a safety alert. NVIDIA trades above its
 * close, so it has no command.
 *
 * The server runs on the real clock, and buy commands only exist outside the NYSE regular
 * session (spec §8.3 "Sessions"). Each test reads the session the server reports and checks the
 * behavior of that session: the buy flow outside it, `MARKET_OPEN` during it.
 */
import { describe, expect, it } from 'vitest';
import { bff, expectApiError, expectNoSecrets, mock } from '../support/client';
import { BFF_URL } from '../support/env';
import {
  ATTRIBUTION,
  COMMAND_FEED,
  EMPTY_WALLET,
  FEED_ONDO,
  FEED_XSTOCK,
  PAUSED_MINT,
  RWA,
  TRADER,
  USDC_MINT,
  catalog,
} from '../support/fixtures';
import type { ApiErrorBody, DataBody, SwapQuote } from '../support/types';

interface Command {
  id: string;
  type: string;
  assetId: string;
  title: string;
  action: { kind: string; suggestedAmountUsd?: string };
  metrics: {
    priceUsd: number | null;
    referenceCloseUsd: number | null;
    referenceDate: string | null;
    premiumPct: number | null;
    reserveUsd: number | null;
    session: string;
    maxSizeUsd?: number | null;
    impactAt20Pct?: number | null;
    confidence?: {
      level: string;
      sigma: number;
      percentile: number;
      sessions: number;
    } | null;
  };
  assetImage: string | null;
  token: { mint: string; symbol: string; issuerId: string | null };
}

interface SnapshotEvent {
  commands: Command[];
  attribution: string;
}

type Prepared = SwapQuote & {
  commandId: string;
  chosen: { mint: string; symbol: string; issuerId: string | null; shares: string };
  alternatives: {
    mint: string;
    shares: string | null;
    chosenAdvantagePct: number | null;
    skipReason: string | null;
  }[];
  explanation: string | null;
};

const BUY_ID = `buy_below_reference:${COMMAND_FEED.rwa}:${FEED_XSTOCK.mint}`;
/** Mirrors formatTradingDate in @reiy/core: "2026-12-08" -> "Dec 8" (the e2e runner has no packages). */
function formatTradingDate(isoDate: string): string {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const [, month, day] = isoDate.split('-');
  return `${months[Number(month) - 1]} ${Number(day)}`;
}

const BUY_TITLE = `Buy ${COMMAND_FEED.name} 1.0% below the NYSE close of ${formatTradingDate(catalog.referencePrice.closeDate)}, through ${FEED_XSTOCK.displaySymbol}`;
const SAFETY_ID = `safety_alert:${RWA.paused}:${PAUSED_MINT}`;

/**
 * Opens the SSE stream and reads until the first `snapshot` event. The stream is closed before
 * returning, which also stops the server's command hub once no one else listens.
 */
async function readSnapshot(path: string) {
  const controller = new AbortController();
  const response = await fetch(`${BFF_URL}${path}`, { signal: controller.signal });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const deadline = Date.now() + 15_000;
  try {
    while (!/event: snapshot\ndata: .*\n\n/.test(text) && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    controller.abort();
  }
  expectNoSecrets(text);
  const match = /event: snapshot\ndata: (.*)\n\n/.exec(text);
  expect(match, `no snapshot event in: ${text.slice(0, 500)}`).not.toBeNull();
  return { response, text, snapshot: JSON.parse(match![1]!) as SnapshotEvent };
}

/**
 * Whether the NYSE is in its regular session now, as the server classifies it. Read from the
 * Paused Corp safety alert, which exists in every session. Not from `GET /api/rwa/watchlist`: its
 * lease would keep the hub (and its prices) warm into the next test file.
 */
async function marketOpen(): Promise<boolean> {
  const { snapshot } = await readSnapshot('/api/stream/commands');
  const alert = snapshot.commands.find((command) => command.id === SAFETY_ID);
  expect(alert, 'the safety alert carries the session').toBeDefined();
  return alert!.metrics.session === 'REGULAR';
}

/**
 * Upstream calls only `prepare` makes (asset detail, reference close, orders). The price hub of
 * a stream that is still shutting down may poll prices meanwhile, so those are not counted.
 */
async function preparationCalls(since: number) {
  return (await mock.requests({ since })).filter(
    (call) =>
      call.upstream === 'jupiter' ||
      call.upstream === 'marketstack' ||
      call.path === `/rwas/${COMMAND_FEED.rwa}`,
  );
}

function prepare(body: unknown, country?: string) {
  return bff<DataBody<Prepared> & ApiErrorBody>('/api/commands/prepare', {
    body,
    ...(country !== undefined && { country }),
  });
}

describe('GET /api/stream/commands', () => {
  it('opens with a snapshot that holds the buy command with its exact title', async () => {
    const open = await marketOpen();
    const { response, text, snapshot } = await readSnapshot('/api/stream/commands');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(text.startsWith('retry: 3000\n\n')).toBe(true);
    expect(snapshot.attribution).toBe(ATTRIBUTION);

    // The paused mint is only ever a safety alert, in every session; NVIDIA trades above its close.
    expect(snapshot.commands.find((command) => command.id === SAFETY_ID)).toMatchObject({
      type: 'safety_alert',
      title: 'PAUSx is paused by its issuer — trading is blocked',
      action: { kind: 'view' },
    });
    expect(snapshot.commands.filter((command) => command.assetId === RWA.xstock)).toEqual([]);

    const buy = snapshot.commands.find((command) => command.id === BUY_ID);
    if (open) {
      // During the regular session the previous close is not the latest price: no buy command.
      expect(snapshot.commands.filter((command) => command.type === 'buy_below_reference')).toEqual(
        [],
      );
      return;
    }
    expect(buy).toMatchObject({
      type: 'buy_below_reference',
      assetId: COMMAND_FEED.rwa,
      // The /rwas/{id} `small` logo of the mock (an https URL, so it passes the BFF check).
      assetImage: `https://mock-upstream.invalid/images/${COMMAND_FEED.rwa}-small.png`,
      title: BUY_TITLE,
      action: { kind: 'buy', suggestedAmountUsd: '20' },
      token: { mint: FEED_XSTOCK.mint, symbol: FEED_XSTOCK.displaySymbol, issuerId: 'xstocks' },
      metrics: {
        priceUsd: Number(FEED_XSTOCK.price),
        referenceCloseUsd: catalog.referencePrice.closes.SPY,
        referenceDate: catalog.referencePrice.closeDate,
        reserveUsd: Number(FEED_XSTOCK.reserveUsd),
      },
    });
    expect(buy?.metrics.session).not.toBe('REGULAR');
  });

  it('gives the buy command a suggested size and a confidence from the daily history', async () => {
    if (await marketOpen()) return; // No buy command during the regular session.
    const { snapshot } = await readSnapshot('/api/stream/commands');
    expect(snapshot.attribution).toBe(ATTRIBUTION);
    const buy = snapshot.commands.find((command) => command.id === BUY_ID);
    // $5M reserve: 0.005 × 2.5M / 0.995 = 12,562.8… → $12,000; $20 → 20 / 2,500,020.
    expect(buy?.metrics.maxSizeUsd).toBe(12_000);
    expect(buy?.metrics.impactAt20Pct).toBeCloseTo((20 / 2_500_020) * 100, 9);
    // The mock history sits ±0.2% around the $600 close, so a 1% discount is rare.
    expect(buy?.metrics.confidence).toMatchObject({ level: 'rare', percentile: 100 });
    expect(buy?.metrics.confidence?.sessions).toBeGreaterThanOrEqual(10);
    expect(buy?.metrics.confidence?.sigma).toBeGreaterThan(2);
    // Gaps and alerts carry no buy signals.
    const alert = snapshot.commands.find((command) => command.id === SAFETY_ID);
    expect(alert?.metrics).not.toHaveProperty('maxSizeUsd');
    expect(alert?.metrics).not.toHaveProperty('confidence');
  });

  it('reads the NYSE history in one batched Marketstack request at most', async () => {
    const since = await mock.mark();
    await readSnapshot('/api/stream/commands');
    const historyCalls = (await mock.requests({ since, upstream: 'marketstack' })).filter(
      (call) => call.path === '/eod',
    );
    // Cached until the next end-of-day bar: a warm server sends none.
    expect(historyCalls.length).toBeLessThanOrEqual(1);
    for (const call of historyCalls) expect(String(call.query.symbols).split(',')).toContain('SPY');
  });

  it('gives a wallet its own feed and reads its holdings with networks=solana', async () => {
    const open = await marketOpen();
    const since = await mock.mark();
    const { response, snapshot } = await readSnapshot(`/api/stream/commands?wallet=${TRADER}`);
    expect(response.status).toBe(200);
    const ids = snapshot.commands.map((command) => command.id);
    if (open) expect(ids).not.toContain(BUY_ID);
    else expect(ids).toContain(BUY_ID);
    expect(ids).toContain(SAFETY_ID);

    const walletCalls = (await mock.requests({ since, upstream: 'coingecko' })).filter((call) =>
      call.path.startsWith(`/onchain/wallets/${TRADER}/`),
    );
    // Served from the BFF cache when another test read this wallet less than a minute ago.
    for (const call of walletCalls) expect(call.query.networks).toBe('solana');
  });

  it('rejects an invalid wallet with a JSON 400 before streaming', async () => {
    const response = await bff('/api/stream/commands?wallet=not-a-wallet');
    expectApiError(response, 400, 'BAD_REQUEST');
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
  });
});

describe('POST /api/commands/prepare', () => {
  it('quotes both ETF tokens and returns the order of the one with more shares', async () => {
    const open = await marketOpen();
    const since = await mock.mark();
    const response = await prepare({ commandId: BUY_ID, amount: '20', taker: TRADER });

    if (open) {
      // During the regular session the buy is stale before any quote: no Jupiter call.
      expectApiError(response, 409, 'COMMAND_STALE');
      expect(response.body.error.details).toMatchObject({
        reason: 'MARKET_OPEN',
        attribution: ATTRIBUTION,
        current: { id: BUY_ID, metrics: { session: 'REGULAR' } },
      });
      expect((await mock.requests({ since, upstream: 'jupiter' })).length).toBe(0);
      return;
    }

    expect(response.status, response.text).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = response.body.data;
    expect(data).toMatchObject({
      commandId: BUY_ID,
      inAmount: '20000000',
      gasless: true,
      safety: { mint: FEED_XSTOCK.mint, canTrade: true },
      chosen: {
        mint: FEED_XSTOCK.mint,
        symbol: FEED_XSTOCK.displaySymbol,
        issuerId: 'xstocks',
        shares: '0.03367003',
      },
      alternatives: [{ mint: FEED_ONDO.mint, shares: '0.03358522', skipReason: null }],
      explanation: `${FEED_XSTOCK.displaySymbol} gives 0.3% more ${COMMAND_FEED.name} shares than ${FEED_ONDO.displaySymbol} for $20 after fees.`,
    });
    expect(data.transaction.length).toBeGreaterThan(0);
    expect(data.alternatives[0]?.chosenAdvantagePct).toBeCloseTo(0.2525, 3);

    // One USDC order per token for the same amount, in automatic (gasless) mode.
    const orders = (await mock.requests({ since, upstream: 'jupiter' })).filter(
      (call) => call.path === '/order',
    );
    expect(orders.map((call) => call.query.outputMint).sort()).toEqual(
      [FEED_XSTOCK.mint, FEED_ONDO.mint].sort(),
    );
    for (const call of orders) {
      expect(call.query).toMatchObject({ inputMint: USDC_MINT, amount: '20000000', taker: TRADER });
      expect(call.query).not.toHaveProperty('slippageBps');
      expect(call.query).not.toHaveProperty('referralAccount');
      expect(call.query).not.toHaveProperty('excludeRouters');
    }
  });

  it('refuses a buy from a wallet without USDC before asking Jupiter', async () => {
    const open = await marketOpen();
    const since = await mock.mark();
    const response = await prepare({ commandId: BUY_ID, amount: '20', taker: EMPTY_WALLET });
    // During the regular session the buy is stale before the wallet is read.
    if (open) {
      expectApiError(response, 409, 'COMMAND_STALE');
      return;
    }
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect(response.body.error.details).toEqual({
      reason: 'INSUFFICIENT_FUNDS',
      code: null,
      mint: USDC_MINT,
      needRaw: '20000000',
      haveRaw: '0',
    });
    expect((await mock.requests({ since, upstream: 'jupiter' })).length).toBe(0);
  });

  it('rejects a view command with 400', async () => {
    expectApiError(
      await prepare({ commandId: SAFETY_ID, amount: '20', taker: TRADER }),
      400,
      'BAD_REQUEST',
    );
  });

  it('rejects an invalid body with 400 before any upstream call', async () => {
    const since = await mock.mark();
    expectApiError(
      await prepare({ commandId: BUY_ID, amount: '20', taker: TRADER, slippageBps: 50 }),
      400,
      'BAD_REQUEST',
    );
    expectApiError(
      await prepare({ commandId: 'nope', amount: '20', taker: TRADER }),
      400,
      'BAD_REQUEST',
    );
    expect(await preparationCalls(since)).toEqual([]);
  });

  it('is geofenced like swap: 451 from the US', async () => {
    const since = await mock.mark();
    const response = await prepare({ commandId: BUY_ID, amount: '20', taker: TRADER }, 'US');
    expectApiError(response, 451, 'GEO_BLOCKED');
    expect(await preparationCalls(since)).toEqual([]);
  });

  // Last in the file: it moves the mock market (restored afterwards).
  it('returns 409 COMMAND_STALE once the price is back above the exit threshold', async () => {
    const open = await marketOpen();
    // $599 against the $600 close: 0.2% below, under the 0.5% exit threshold.
    await mock.setPrice(FEED_XSTOCK.mint, '599');
    try {
      // The BFF caches onchain prices for 15 s, so the change shows up within that window.
      let response = await prepare({ commandId: BUY_ID, amount: '20', taker: TRADER });
      const deadline = Date.now() + 45_000;
      while (response.status === 200 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        response = await prepare({ commandId: BUY_ID, amount: '20', taker: TRADER });
      }
      expectApiError(response, 409, 'COMMAND_STALE');
      expect(response.body.error.details).toMatchObject({
        // The regular session ends the command before its price is compared.
        reason: open ? 'MARKET_OPEN' : 'TRIGGER_GONE',
        attribution: ATTRIBUTION,
        current: {
          id: BUY_ID,
          title: `Buy ${COMMAND_FEED.name} 0.2% below the NYSE close of ${formatTradingDate(catalog.referencePrice.closeDate)}, through ${FEED_XSTOCK.displaySymbol}`,
          metrics: { priceUsd: 599, referenceCloseUsd: catalog.referencePrice.closes.SPY },
        },
      });
    } finally {
      await mock.setPrice(FEED_XSTOCK.mint, null);
    }
  }, 60_000);
});

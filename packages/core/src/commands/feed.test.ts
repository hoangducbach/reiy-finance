import { describe, expect, it } from 'vitest';
import type { MarketSessionState } from '../types.js';
import { EMPTY_COMMAND_FEED_STATE, MAX_FEED_COMMANDS, MIN_DISPLAY_MS } from './constants.js';
import { commandScore, evaluateCommandFeed } from './feed.js';
import {
  asset,
  NVDAON,
  NVDAX,
  NVIDIA_IMAGE,
  pausedReport,
  pricedAsset,
  token,
  windowReport,
} from './test-support.js';
import type {
  AssetSnapshot,
  CommandFeedResult,
  CommandFeedState,
  HoldingSnapshot,
} from './types.js';

/** The session is passed in explicitly; buy commands only run outside the regular session. */
const T0 = Date.UTC(2026, 11, 9, 15, 0);
const BUY = `buy_below_reference:nvidia:${NVDAX}`;
const GAP = `off_hours_gap:nvidia:${NVDAX}`;

function run(
  assets: AssetSnapshot[],
  opts: {
    session?: MarketSessionState;
    now?: number;
    previous?: CommandFeedState;
    holdings?: HoldingSnapshot[];
    featuredAssetIds?: string[];
  } = {},
): CommandFeedResult {
  return evaluateCommandFeed({
    assets,
    session: opts.session ?? 'CLOSED',
    holdings: opts.holdings,
    now: opts.now ?? T0,
    previous: opts.previous ?? EMPTY_COMMAND_FEED_STATE,
    featuredAssetIds: opts.featuredAssetIds,
  });
}

const nvidiaAt = (priceUsd: number) => asset({ tokens: [token({ mint: NVDAX, priceUsd })] });
const ids = (result: CommandFeedResult) => result.commands.map((c) => c.id);

describe('buy_below_reference', () => {
  it('enters at a 0.8% discount', () => {
    const result = run([nvidiaAt(99.2)]);
    expect(ids(result)).toEqual([BUY]);
    expect(result.commands[0]?.title).toBe(
      'Buy NVIDIA 0.8% below the NYSE close of Dec 8, through NVDAx',
    );
    expect(result.upserts).toEqual(result.commands);
    expect(result.removals).toEqual([]);
  });

  it('does not enter at a 0.79% discount', () => {
    expect(ids(run([nvidiaAt(99.21)]))).toEqual([]);
  });

  it('stays at 0.6% and leaves at 0.49% once the minimum display time is over', () => {
    const first = run([nvidiaAt(99)]);
    const later = T0 + MIN_DISPLAY_MS;
    const stays = run([nvidiaAt(99.4)], { now: later, previous: first.state });
    expect(ids(stays)).toEqual([BUY]);
    expect(stays.commands[0]?.title).toBe(
      'Buy NVIDIA 0.6% below the NYSE close of Dec 8, through NVDAx',
    );
    const leaves = run([nvidiaAt(99.51)], { now: later + 1, previous: stays.state });
    expect(ids(leaves)).toEqual([]);
    expect(leaves.removals).toEqual([{ id: BUY, reason: 'TRIGGER_GONE' }]);
  });

  it('needs the enter threshold again after leaving', () => {
    const first = run([nvidiaAt(99)]);
    const gone = run([nvidiaAt(99.6)], { now: T0 + MIN_DISPLAY_MS, previous: first.state });
    expect(
      ids(run([nvidiaAt(99.4)], { now: T0 + MIN_DISPLAY_MS + 1, previous: gone.state })),
    ).toEqual([]);
  });

  it('skips tokens below the minimum reserve', () => {
    const a = asset({
      tokens: [
        token({ mint: NVDAON, symbol: 'NVDAon', priceUsd: 95, reserveUsd: 24_999 }),
        token({ mint: NVDAX, priceUsd: 99.2 }),
      ],
    });
    expect(ids(run([a]))).toEqual([BUY]);
    expect(ids(run([asset({ tokens: [a.tokens[0]!] })]))).toEqual([]);
  });

  it('never offers a blocked token and raises a safety alert for it instead', () => {
    const a = asset({
      tokens: [
        token({ mint: NVDAON, symbol: 'NVDAon', priceUsd: 95, safety: pausedReport(NVDAON) }),
        token({ mint: NVDAX, priceUsd: 99.2 }),
      ],
    });
    const result = run([a]);
    expect(ids(result)).toEqual([BUY, `safety_alert:nvidia:${NVDAON}`]);
    expect(result.commands[1]?.title).toBe('NVDAon is paused by its issuer — trading is blocked');
  });

  it('removes a buy at once when its token gets blocked inside the minimum display time', () => {
    const first = run([nvidiaAt(99)]);
    const blocked = asset({
      tokens: [token({ mint: NVDAX, priceUsd: 99, safety: windowReport(NVDAX) })],
    });
    const result = run([blocked], { now: T0 + 1_000, previous: first.state });
    expect(ids(result)).toEqual([`safety_alert:nvidia:${NVDAX}`]);
    expect(result.removals).toEqual([{ id: BUY, reason: 'TOKEN_BLOCKED' }]);
    expect(result.upserts.map((c) => c.title)).toEqual([
      'NVDAx is changing its share multiplier — trading resumes shortly',
    ]);
  });

  it.each(['PRE_MARKET', 'AFTER_HOURS', 'CLOSED'] as const)('enters during %s', (session) => {
    expect(ids(run([nvidiaAt(99.2)], { session }))).toEqual([BUY]);
  });

  it('never enters during the regular session, however deep the discount', () => {
    const result = run([nvidiaAt(90)], { session: 'REGULAR' });
    expect(ids(result)).toEqual([]);
    expect(result.upserts).toEqual([]);
  });

  it('leaves at once when the regular session starts, even inside the minimum display time', () => {
    const first = run([nvidiaAt(99)], { session: 'PRE_MARKET' });
    expect(ids(first)).toEqual([BUY]);
    const open = run([nvidiaAt(99)], {
      session: 'REGULAR',
      now: T0 + 1_000,
      previous: first.state,
    });
    expect(ids(open)).toEqual([]);
    expect(open.state.entries).toEqual([]);
    expect(open.removals).toEqual([{ id: BUY, reason: 'MARKET_OPEN' }]);
  });

  it('comes back after the close once the discount reaches the enter threshold', () => {
    const open = run([nvidiaAt(99)], { session: 'REGULAR' });
    const after = run([nvidiaAt(99)], {
      session: 'AFTER_HOURS',
      now: T0 + 60_000,
      previous: open.state,
    });
    expect(ids(after)).toEqual([BUY]);
  });

  it('keeps the shown token while it holds, even if another token gets cheaper', () => {
    const first = run([nvidiaAt(99)]);
    const a = asset({
      tokens: [
        token({ mint: NVDAX, priceUsd: 99.3 }),
        token({ mint: NVDAON, symbol: 'NVDAon', priceUsd: 98 }),
      ],
    });
    expect(ids(run([a], { now: T0 + 20_000, previous: first.state }))).toEqual([BUY]);
  });
});

describe('off_hours_gap', () => {
  it.each(['PRE_MARKET', 'AFTER_HOURS', 'CLOSED'] as const)(
    'enters at a 1.5% gap during %s',
    (session) => {
      const result = run([nvidiaAt(101.5)], { session });
      expect(ids(result)).toEqual([GAP]);
      expect(result.commands[0]).toMatchObject({
        title: 'NVIDIA trades 1.5% above its last NYSE close while the market is closed',
        action: { kind: 'view' },
        severity: 'info',
      });
    },
  );

  it('never enters during the regular session', () => {
    expect(ids(run([nvidiaAt(103)], { session: 'REGULAR' }))).toEqual([]);
  });

  it('does not enter at 1.49%', () => {
    expect(ids(run([nvidiaAt(101.49)], { session: 'CLOSED' }))).toEqual([]);
  });

  it('leaves a discount to the buy command, so an asset never gets both', () => {
    const result = run([nvidiaAt(98)], { session: 'PRE_MARKET' });
    expect(result.commands.map((c) => c.title)).toEqual([
      'Buy NVIDIA 2.0% below the NYSE close of Dec 8, through NVDAx',
    ]);
  });

  it('hands over to the buy command when the premium turns into a discount', () => {
    const first = run([nvidiaAt(102)], { session: 'CLOSED' });
    expect(ids(first)).toEqual([GAP]);
    const flipped = run([nvidiaAt(98)], {
      session: 'CLOSED',
      now: T0 + MIN_DISPLAY_MS,
      previous: first.state,
    });
    expect(ids(flipped)).toEqual([BUY]);
    expect(flipped.removals).toEqual([{ id: GAP, reason: 'TRIGGER_GONE' }]);
  });

  it('stays at 1.0%, leaves under 1.0% and when the market opens', () => {
    const first = run([nvidiaAt(102)], { session: 'CLOSED' });
    const later = T0 + MIN_DISPLAY_MS;
    const stays = run([nvidiaAt(101)], { session: 'CLOSED', now: later, previous: first.state });
    expect(ids(stays)).toEqual([GAP]);
    expect(
      run([nvidiaAt(100.99)], { session: 'CLOSED', now: later, previous: stays.state }).removals,
    ).toEqual([{ id: GAP, reason: 'TRIGGER_GONE' }]);
    expect(
      run([nvidiaAt(102)], { session: 'REGULAR', now: later, previous: stays.state }).removals,
    ).toEqual([{ id: GAP, reason: 'MARKET_OPEN' }]);
  });

  it('leaves at once when the market opens, even inside the minimum display time', () => {
    const first = run([nvidiaAt(102)], { session: 'PRE_MARKET' });
    const open = run([nvidiaAt(102)], { session: 'REGULAR', now: T0 + 1, previous: first.state });
    expect(ids(open)).toEqual([]);
    expect(open.removals).toEqual([{ id: GAP, reason: 'MARKET_OPEN' }]);
  });
});

describe('minimum display time', () => {
  it('keeps a command with its last metrics while its trigger is gone', () => {
    const first = run([nvidiaAt(99)]);
    const shown = first.commands[0];
    const result = run([nvidiaAt(99.9)], { now: T0 + MIN_DISPLAY_MS - 1, previous: first.state });
    expect(result.commands).toEqual([shown]);
    expect(result.commands[0]).toBe(shown);
    expect(result.upserts).toEqual([]);
    expect(result.removals).toEqual([]);
    expect(
      run([nvidiaAt(99.9)], { now: T0 + MIN_DISPLAY_MS, previous: result.state }).removals,
    ).toEqual([{ id: BUY, reason: 'TRIGGER_GONE' }]);
  });

  it('keeps a command whose asset left the snapshot, then removes it', () => {
    const first = run([nvidiaAt(99)]);
    expect(ids(run([], { now: T0 + 1, previous: first.state }))).toEqual([BUY]);
    expect(run([], { now: T0 + MIN_DISPLAY_MS, previous: first.state }).removals).toEqual([
      { id: BUY, reason: 'TOKEN_MISSING' },
    ]);
  });

  it('tracks when a command entered the feed', () => {
    const first = run([nvidiaAt(99)]);
    const second = run([nvidiaAt(98.9)], { now: T0 + 30_000, previous: first.state });
    expect(second.state.entries.map((e) => e.shownSinceMs)).toEqual([T0]);
  });
});

describe('upserts and ids', () => {
  it('sends nothing when nothing changed and keeps the previous updatedAt', () => {
    const first = run([nvidiaAt(99)]);
    const second = run([nvidiaAt(99)], { now: T0 + 60_000, previous: first.state });
    expect(second.upserts).toEqual([]);
    expect(second.removals).toEqual([]);
    expect(second.commands[0]?.updatedAt).toBe(new Date(T0).toISOString());
  });

  it('upserts a changed metric under the same id', () => {
    const first = run([nvidiaAt(99)]);
    const second = run([nvidiaAt(98.99)], { now: T0 + 60_000, previous: first.state });
    expect(second.upserts).toHaveLength(1);
    expect(second.upserts[0]).toMatchObject({
      id: BUY,
      metrics: { priceUsd: 98.99 },
      updatedAt: new Date(T0 + 60_000).toISOString(),
    });
  });

  it('copies the asset logo onto the command and upserts when it changes', () => {
    const first = run([nvidiaAt(99)]);
    expect(first.commands[0]?.assetImage).toBe(NVIDIA_IMAGE);
    const logo = 'https://coin-images.coingecko.com/coins/images/2/small/nvidia-new.png';
    const second = run([{ ...nvidiaAt(99), assetImage: logo }], {
      now: T0 + 60_000,
      previous: first.state,
    });
    expect(second.upserts.map((c) => c.assetImage)).toEqual([logo]);
  });

  it('upserts when the session changes', () => {
    const first = run([nvidiaAt(99)], { session: 'PRE_MARKET' });
    const second = run([nvidiaAt(99)], {
      session: 'AFTER_HOURS',
      now: T0 + 1,
      previous: first.state,
    });
    expect(second.upserts.map((c) => c.metrics.session)).toEqual(['AFTER_HOURS']);
  });

  it('builds the same ids from the same snapshot', () => {
    const a = [nvidiaAt(98), pricedAsset('apple', 97)];
    expect(ids(run(a, { session: 'CLOSED' }))).toEqual(ids(run(a, { session: 'CLOSED' })));
    expect(ids(run(a))).toEqual([
      'buy_below_reference:apple:apple-mint',
      `buy_below_reference:nvidia:${NVDAX}`,
    ]);
  });
});

describe('ranking', () => {
  it('scores |premium| x log10(reserve)', () => {
    const [command] = run([pricedAsset('apple', 98, { reserveUsd: 1_000_000 })]).commands;
    expect(command && commandScore(command)).toBeCloseTo(12, 9);
  });

  it('breaks an exact score tie on the confidence, never a score difference', () => {
    const calm = [0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2];
    const usual = [-2.2, -1.8, -2.2, -1.8, -2.2, -1.8, -2.2, -1.8, -2.2, -1.8];
    // Same price and reserve, so the same score; "a-usual" would win the id tie-break.
    const tied = run([
      pricedAsset('a-usual', 98, { premiumHistoryPct: usual }),
      pricedAsset('b-rare', 98, { premiumHistoryPct: calm }),
      pricedAsset('c-none', 98),
    ]);
    expect(tied.commands.map((c) => c.assetId)).toEqual(['b-rare', 'a-usual', 'c-none']);

    // A larger score still wins over a rarer discount.
    const scored = run([
      pricedAsset('rare', 98, { premiumHistoryPct: calm }),
      pricedAsset('deeper', 97, { premiumHistoryPct: usual }),
    ]);
    expect(scored.commands.map((c) => c.assetId)).toEqual(['deeper', 'rare']);
  });

  it('upserts a buy when its confidence arrives', () => {
    const calm = [0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2];
    const first = run([nvidiaAt(99)]);
    expect(first.commands[0]?.metrics.confidence).toBeNull();
    const withHistory = asset({
      tokens: [token({ mint: NVDAX, priceUsd: 99, premiumHistoryPct: calm })],
    });
    const second = run([withHistory], { now: T0 + 1, previous: first.state });
    expect(second.upserts.map((c) => c.metrics.confidence?.level)).toEqual(['rare']);
    const third = run([withHistory], { now: T0 + 2, previous: second.state });
    expect(third.upserts).toEqual([]);
  });

  it('ranks a deeper pool first at the same premium', () => {
    const result = run([
      pricedAsset('shallow', 98, { reserveUsd: 30_000 }),
      pricedAsset('deep', 98, { reserveUsd: 5_000_000 }),
    ]);
    expect(result.commands.map((c) => c.assetId)).toEqual(['deep', 'shallow']);
  });

  it('puts held safety alerts first, then take-profit, buys, and other safety alerts', () => {
    const result = run(
      [
        pricedAsset('buy', 97),
        pricedAsset('held', 100, { safety: pausedReport('held-mint') }),
        pricedAsset('other', 100, { safety: pausedReport('other-mint') }),
        pricedAsset('profit', 100),
      ],
      {
        holdings: [
          { mint: 'held-mint', assetId: 'held', unrealizedPnlPct: 1 },
          { mint: 'profit-mint', assetId: 'profit', unrealizedPnlPct: 5 },
        ],
      },
    );
    expect(ids(result)).toEqual([
      'safety_alert:held:held-mint',
      'take_profit:profit:profit-mint',
      'buy_below_reference:buy:buy-mint',
      'safety_alert:other:other-mint',
    ]);
    expect(result.commands[1]).toMatchObject({
      title: 'You are up 5.0% on PROFIT — sell half?',
      action: { kind: 'sell' },
    });
  });

  it('only offers take-profit from 5% on a tradable token', () => {
    const holdings = (pnl: number | null): HoldingSnapshot[] => [
      { mint: NVDAX, assetId: 'nvidia', unrealizedPnlPct: pnl },
    ];
    expect(ids(run([nvidiaAt(100)], { holdings: holdings(4.99) }))).toEqual([]);
    expect(ids(run([nvidiaAt(100)], { holdings: holdings(null) }))).toEqual([]);
    const blocked = asset({ tokens: [token({ mint: NVDAX, safety: pausedReport(NVDAX) })] });
    expect(ids(run([blocked], { holdings: holdings(10) }))).toEqual([
      `safety_alert:nvidia:${NVDAX}`,
    ]);
  });

  it(`shows at most ${MAX_FEED_COMMANDS} commands, best scores first`, () => {
    const assets = [91, 92, 93, 94, 95, 96, 97].map((price) => pricedAsset(`a${price}`, price));
    const result = run(assets);
    expect(result.commands.map((c) => c.assetId)).toEqual(['a91', 'a92', 'a93', 'a94', 'a95']);
  });

  it('lets an unheld safety alert fill a free slot but not take a scored one', () => {
    const buys = [91, 92, 93, 94].map((price) => pricedAsset(`a${price}`, price));
    const alert = pricedAsset('zz', 100, { safety: pausedReport('zz-mint') });
    expect(ids(run([...buys, alert])).at(-1)).toBe('safety_alert:zz:zz-mint');
    const full = run([...buys, pricedAsset('a95', 95), alert]);
    expect(ids(full)).not.toContain('safety_alert:zz:zz-mint');
  });

  it('keeps a command in its minimum display time against a better newcomer', () => {
    const assets = [91, 92, 93, 94, 95].map((price) => pricedAsset(`a${price}`, price));
    const first = run(assets);
    const newcomer = pricedAsset('a90', 90);
    const inside = run([...assets, newcomer], { now: T0 + 1_000, previous: first.state });
    expect(inside.commands.map((c) => c.assetId)).toEqual(['a91', 'a92', 'a93', 'a94', 'a95']);
    const after = run([...assets, newcomer], {
      now: T0 + MIN_DISPLAY_MS,
      previous: inside.state,
    });
    expect(after.commands.map((c) => c.assetId)).toEqual(['a90', 'a91', 'a92', 'a93', 'a94']);
    expect(after.removals).toEqual([
      { id: 'buy_below_reference:a95:a95-mint', reason: 'RANKED_OUT' },
    ]);
    expect(after.upserts.map((c) => c.assetId)).toEqual(['a90']);
  });

  it('lets a held safety alert take a slot inside the minimum display time', () => {
    const assets = [91, 92, 93, 94, 95].map((price) => pricedAsset(`a${price}`, price));
    const first = run(assets);
    const held = pricedAsset('held', 100, { safety: pausedReport('held-mint') });
    const result = run([...assets, held], {
      now: T0 + 1_000,
      previous: first.state,
      holdings: [{ mint: 'held-mint', assetId: 'held', unrealizedPnlPct: null }],
    });
    expect(ids(result)[0]).toBe('safety_alert:held:held-mint');
    expect(result.commands).toHaveLength(MAX_FEED_COMMANDS);
    expect(result.removals).toEqual([
      { id: 'buy_below_reference:a95:a95-mint', reason: 'RANKED_OUT' },
    ]);
  });
});

describe('regular NYSE session', () => {
  it('still raises safety alerts and take-profit commands', () => {
    const result = run(
      [
        pricedAsset('cheap', 90),
        pricedAsset('paused', 100, { safety: pausedReport('paused-mint') }),
        pricedAsset('profit', 100),
      ],
      {
        session: 'REGULAR',
        holdings: [{ mint: 'profit-mint', assetId: 'profit', unrealizedPnlPct: 6 }],
      },
    );
    expect(ids(result)).toEqual([
      'take_profit:profit:profit-mint',
      'safety_alert:paused:paused-mint',
    ]);
  });
});

describe('featured assets', () => {
  const buys = [91, 92, 93, 94, 95].map((price) => pricedAsset(`a${price}`, price));
  const demoAt = (safety: ReturnType<typeof pausedReport> | null = null) =>
    pricedAsset('demo', 99, safety === null ? {} : { safety });
  const DEMO_BUY = 'buy_below_reference:demo:demo-mint';
  const DEMO_ALERT = 'safety_alert:demo:demo-mint';

  it('changes nothing without featured assets', () => {
    expect(ids(run([...buys, demoAt()]))).not.toContain(DEMO_BUY);
  });

  it('ranks a featured buy first, even with the lowest score', () => {
    const result = run([...buys, demoAt()], { featuredAssetIds: ['demo'] });
    expect(ids(result)[0]).toBe(DEMO_BUY);
    expect(result.commands).toHaveLength(MAX_FEED_COMMANDS);
    expect(result.commands.map((c) => c.assetId)).toEqual(['demo', 'a91', 'a92', 'a93', 'a94']);
  });

  it('ranks a featured safety alert first, ahead of a held one', () => {
    const held = pricedAsset('held', 100, { safety: pausedReport('held-mint') });
    const result = run([held, demoAt(pausedReport('demo-mint'))], {
      featuredAssetIds: ['demo'],
      holdings: [{ mint: 'held-mint', assetId: 'held', unrealizedPnlPct: null }],
    });
    expect(ids(result)).toEqual([DEMO_ALERT, 'safety_alert:held:held-mint']);
  });

  it('flips the featured buy to its safety alert at once, inside the minimum display time', () => {
    const first = run([...buys, demoAt()], { featuredAssetIds: ['demo'] });
    const paused = run([...buys, demoAt(pausedReport('demo-mint'))], {
      featuredAssetIds: ['demo'],
      now: T0 + 1_000,
      previous: first.state,
    });
    expect(ids(paused)[0]).toBe(DEMO_ALERT);
    expect(paused.commands[0]?.title).toBe('DEMOx is paused by its issuer — trading is blocked');
    expect(paused.removals).toEqual([{ id: DEMO_BUY, reason: 'TOKEN_BLOCKED' }]);
    expect(paused.upserts.map((c) => c.id)).toEqual([DEMO_ALERT]);

    // Resumed: the buy is back at once; the alert keeps its minimum display time.
    const resumed = run([...buys, demoAt()], {
      featuredAssetIds: ['demo'],
      now: T0 + 2_000,
      previous: paused.state,
    });
    expect(ids(resumed).slice(0, 2)).toEqual([DEMO_BUY, DEMO_ALERT]);
    const later = run([...buys, demoAt()], {
      featuredAssetIds: ['demo'],
      now: T0 + 1_000 + MIN_DISPLAY_MS,
      previous: resumed.state,
    });
    expect(ids(later)[0]).toBe(DEMO_BUY);
    expect(ids(later)).not.toContain(DEMO_ALERT);
    expect(later.removals).toContainEqual({ id: DEMO_ALERT, reason: 'TRIGGER_GONE' });
  });
});

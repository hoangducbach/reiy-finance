import { describe, expect, it } from 'vitest';
import { buyThresholdsFor, MIN_RESERVE_USD } from './constants.js';
import { asset, NVDAON, NVDAX, NVIDIA_IMAGE, pausedReport, token } from './test-support.js';
import {
  bestDisplayToken,
  buildCommand,
  commandId,
  evaluateTrigger,
  isCommandStillValid,
  premiumPct,
} from './triggers.js';
import type { AssetSnapshot, CommandType } from './types.js';

const UPDATED_AT = '2026-12-09T15:00:00.000Z';

function commandFor(type: CommandType, a: AssetSnapshot = asset(), mint = NVDAX) {
  const t = a.tokens.find((x) => x.mint === mint) ?? token({ mint });
  return buildCommand({ type, asset: a, token: t, session: 'CLOSED', updatedAt: UPDATED_AT });
}

describe('premiumPct', () => {
  it('is the percent gap to the close', () => {
    expect(premiumPct(99.2, 100)).toBeCloseTo(-0.8, 12);
    expect(premiumPct(101.5, 100)).toBeCloseTo(1.5, 12);
    expect(premiumPct(100, 100)).toBe(0);
  });

  it.each([
    [null, 100],
    [100, null],
    [undefined, 100],
    [0, 100],
    [100, 0],
    [-1, 100],
    [Number.NaN, 100],
    [100, Number.POSITIVE_INFINITY],
  ])('is null for price %j and close %j', (price, close) => {
    expect(premiumPct(price, close)).toBeNull();
  });
});

describe('commandId', () => {
  it('is type, asset and mint', () => {
    expect(commandId('buy_below_reference', 'nvidia', NVDAX)).toBe(
      `buy_below_reference:nvidia:${NVDAX}`,
    );
  });
});

describe('bestDisplayToken', () => {
  it('picks the cheapest token against the reference', () => {
    const a = asset({
      tokens: [
        token({ mint: NVDAX, priceUsd: 99.5 }),
        token({ mint: NVDAON, symbol: 'NVDAon', priceUsd: 99.1 }),
      ],
    });
    expect(bestDisplayToken(a)?.mint).toBe(NVDAON);
  });

  it('breaks a price tie on the larger reserve', () => {
    const a = asset({
      tokens: [
        token({ mint: NVDAX, priceUsd: 99, reserveUsd: 50_000 }),
        token({ mint: NVDAON, priceUsd: 99, reserveUsd: 80_000 }),
      ],
    });
    expect(bestDisplayToken(a)?.mint).toBe(NVDAON);
  });

  it('excludes tokens below the minimum reserve, blocked or unpriced', () => {
    const a = asset({
      tokens: [
        token({ mint: 'low', priceUsd: 90, reserveUsd: MIN_RESERVE_USD - 0.01 }),
        token({ mint: 'paused', priceUsd: 90, safety: pausedReport('paused') }),
        token({ mint: 'unknown', priceUsd: 90, safety: null }),
        token({ mint: 'noprice', priceUsd: null }),
        token({ mint: 'zero', priceUsd: 0 }),
        token({ mint: 'noreserve', priceUsd: 90, reserveUsd: null }),
        token({ mint: NVDAX, priceUsd: 99.5, reserveUsd: MIN_RESERVE_USD }),
      ],
    });
    expect(bestDisplayToken(a)?.mint).toBe(NVDAX);
  });

  it('returns null without an eligible token', () => {
    expect(bestDisplayToken(asset({ tokens: [token({ mint: NVDAX, reserveUsd: 10 })] }))).toBe(
      null,
    );
  });
});

describe('isCommandStillValid', () => {
  const buy = commandFor(
    'buy_below_reference',
    asset({ tokens: [token({ mint: NVDAX, priceUsd: 99 })] }),
  );

  it('keeps a buy down to the exit threshold', () => {
    const fresh = asset({ tokens: [token({ mint: NVDAX, priceUsd: 99.4 })] });
    expect(isCommandStillValid(buy, fresh, 'CLOSED')).toEqual({ valid: true });
    const atExit = asset({ tokens: [token({ mint: NVDAX, priceUsd: 99.5 })] });
    expect(isCommandStillValid(buy, atExit, 'CLOSED')).toEqual({ valid: true });
  });

  it.each([
    ['TRIGGER_GONE', asset({ tokens: [token({ mint: NVDAX, priceUsd: 99.51 })] })],
    ['TRIGGER_GONE', asset({ tokens: [token({ mint: NVDAX, priceUsd: 99, reserveUsd: 1_000 })] })],
    [
      'TOKEN_BLOCKED',
      asset({ tokens: [token({ mint: NVDAX, priceUsd: 99, safety: pausedReport(NVDAX) })] }),
    ],
    ['TOKEN_BLOCKED', asset({ tokens: [token({ mint: NVDAX, priceUsd: 99, safety: null })] })],
    ['NO_REFERENCE', asset({ reference: null, tokens: [token({ mint: NVDAX, priceUsd: 99 })] })],
    ['TOKEN_MISSING', asset({ tokens: [token({ mint: NVDAON, priceUsd: 99 })] })],
    ['TOKEN_MISSING', null],
  ])('reports %s', (reason, fresh) => {
    expect(isCommandStillValid(buy, fresh, 'CLOSED')).toEqual({ valid: false, reason });
  });

  it.each(['PRE_MARKET', 'AFTER_HOURS', 'CLOSED'] as const)(
    'keeps a buy while the NYSE is not in its regular session (%s)',
    (session) => {
      const fresh = asset({ tokens: [token({ mint: NVDAX, priceUsd: 99 })] });
      expect(isCommandStillValid(buy, fresh, session)).toEqual({ valid: true });
    },
  );

  it('drops a buy during the regular session: the close is no longer the latest price', () => {
    const fresh = asset({ tokens: [token({ mint: NVDAX, priceUsd: 95 })] });
    expect(isCommandStillValid(buy, fresh, 'REGULAR')).toEqual({
      valid: false,
      reason: 'MARKET_OPEN',
    });
  });

  it('reports a blocked token before the open market', () => {
    const blocked = asset({
      tokens: [token({ mint: NVDAX, priceUsd: 95, safety: pausedReport(NVDAX) })],
    });
    expect(isCommandStillValid(buy, blocked, 'REGULAR')).toEqual({
      valid: false,
      reason: 'TOKEN_BLOCKED',
    });
  });

  it('drops an off-hours gap once the market opens or the gap closes', () => {
    const gap = commandFor(
      'off_hours_gap',
      asset({ tokens: [token({ mint: NVDAX, priceUsd: 102 })] }),
    );
    const fresh = asset({ tokens: [token({ mint: NVDAX, priceUsd: 101 })] });
    expect(isCommandStillValid(gap, fresh, 'AFTER_HOURS')).toEqual({ valid: true });
    expect(isCommandStillValid(gap, fresh, 'REGULAR')).toEqual({
      valid: false,
      reason: 'MARKET_OPEN',
    });
    const closed = asset({ tokens: [token({ mint: NVDAX, priceUsd: 100.99 })] });
    expect(isCommandStillValid(gap, closed, 'CLOSED')).toEqual({
      valid: false,
      reason: 'TRIGGER_GONE',
    });
  });

  it('drops an off-hours gap that turns into a discount: the buy command covers it', () => {
    const gap = commandFor(
      'off_hours_gap',
      asset({ tokens: [token({ mint: NVDAX, priceUsd: 102 })] }),
    );
    const below = asset({ tokens: [token({ mint: NVDAX, priceUsd: 98 })] });
    expect(isCommandStillValid(gap, below, 'CLOSED')).toEqual({
      valid: false,
      reason: 'TRIGGER_GONE',
    });
  });

  it('keeps a safety alert only while the token is blocked', () => {
    const blocked = asset({ tokens: [token({ mint: NVDAX, safety: pausedReport(NVDAX) })] });
    const alert = commandFor('safety_alert', blocked);
    expect(isCommandStillValid(alert, blocked, 'REGULAR')).toEqual({ valid: true });
    expect(isCommandStillValid(alert, asset(), 'REGULAR')).toEqual({
      valid: false,
      reason: 'TRIGGER_GONE',
    });
  });

  it('checks take-profit against the holding', () => {
    const tp = commandFor('take_profit');
    const holding = { mint: NVDAX, assetId: 'nvidia', unrealizedPnlPct: 5 };
    expect(isCommandStillValid(tp, asset(), 'REGULAR', [holding])).toEqual({ valid: true });
    expect(
      isCommandStillValid(tp, asset(), 'REGULAR', [{ ...holding, unrealizedPnlPct: 4.99 }]),
    ).toEqual({ valid: false, reason: 'TRIGGER_GONE' });
    expect(isCommandStillValid(tp, asset(), 'REGULAR')).toEqual({
      valid: false,
      reason: 'TRIGGER_GONE',
    });
  });
});

describe('buildCommand', () => {
  it('fills every field from one snapshot', () => {
    const a = asset({ tokens: [token({ mint: NVDAX, priceUsd: 99.2, reserveUsd: 50_000 })] });
    const command = commandFor('buy_below_reference', a);
    expect(command).toEqual({
      id: `buy_below_reference:nvidia:${NVDAX}`,
      type: 'buy_below_reference',
      assetId: 'nvidia',
      assetName: 'NVIDIA',
      assetImage: NVIDIA_IMAGE,
      token: { mint: NVDAX, symbol: 'NVDAx', issuerId: 'xstocks-ecosystem' },
      title: 'Buy NVIDIA 0.8% below the NYSE close of Dec 8, through NVDAx',
      action: { kind: 'buy', suggestedAmountUsd: '20' },
      metrics: {
        priceUsd: 99.2,
        referenceCloseUsd: 100,
        referenceDate: '2026-12-08',
        premiumPct: premiumPct(99.2, 100),
        reserveUsd: 50_000,
        session: 'CLOSED',
        // 0.005 * 25,000 / 0.995 = 125.6… → 120; 20 / (25,000 + 20).
        maxSizeUsd: 120,
        impactAt20Pct: (20 / 25_020) * 100,
        confidence: null,
      },
      severity: 'opportunity',
      updatedAt: UPDATED_AT,
    });
  });

  it("rates a buy against the token's premium history", () => {
    const history = [0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2];
    const a = asset({
      tokens: [token({ mint: NVDAX, priceUsd: 99, premiumHistoryPct: history })],
    });
    expect(commandFor('buy_below_reference', a).metrics.confidence).toMatchObject({
      level: 'rare',
      sessions: 10,
      percentile: 100,
    });
  });

  it('adds sizing and confidence to buy commands only', () => {
    const gap = asset({ tokens: [token({ mint: NVDAX, priceUsd: 102 })] });
    const metrics = commandFor('off_hours_gap', gap).metrics;
    expect(metrics).not.toHaveProperty('maxSizeUsd');
    expect(metrics).not.toHaveProperty('impactAt20Pct');
    expect(metrics).not.toHaveProperty('confidence');
  });

  it('keeps a missing asset logo as null', () => {
    expect(commandFor('buy_below_reference', asset({ assetImage: null })).assetImage).toBeNull();
  });

  it('names the block reason in safety alerts', () => {
    const paused = asset({ tokens: [token({ mint: NVDAX, safety: pausedReport(NVDAX) })] });
    expect(commandFor('safety_alert', paused)).toMatchObject({
      title: 'NVDAx is paused by its issuer — trading is blocked',
      action: { kind: 'view' },
      severity: 'warning',
    });
    const noReason = asset({
      tokens: [token({ mint: NVDAX, safety: { ...pausedReport(NVDAX), blockReason: undefined } })],
    });
    expect(commandFor('safety_alert', noReason).title).toBe(
      'NVDAx is paused by its issuer — trading is blocked',
    );
    const unknown = asset({
      tokens: [
        token({
          mint: NVDAX,
          safety: { ...pausedReport(NVDAX), isPaused: false, blockReason: undefined },
        }),
      ],
    });
    expect(commandFor('safety_alert', unknown).title).toBe(
      'NVDAx failed the safety check — trading is blocked',
    );
  });
});

describe('configurable buy thresholds', () => {
  const at = (priceUsd: number) => asset({ tokens: [token({ mint: NVDAX, priceUsd })] });

  it('keeps the spec default and scales the exit with a configured entry', () => {
    expect(buyThresholdsFor(undefined)).toEqual({ enterPct: 0.8, exitPct: 0.5 });
    expect(buyThresholdsFor(0)).toEqual({ enterPct: 0.8, exitPct: 0.5 });
    expect(buyThresholdsFor(0.25)).toEqual({ enterPct: 0.25, exitPct: 0.1563 });
  });

  it('enters and stays at a lower threshold', () => {
    const low = buyThresholdsFor(0.25);
    // 0.3% below a $100 close.
    expect(
      evaluateTrigger('buy_below_reference', at(99.7), NVDAX, 'CLOSED', [], 'enter').valid,
    ).toBe(false);
    expect(
      evaluateTrigger('buy_below_reference', at(99.7), NVDAX, 'CLOSED', [], 'enter', low).valid,
    ).toBe(true);
    const shown = commandFor('buy_below_reference', at(99.7));
    expect(isCommandStillValid(shown, at(99.8), 'CLOSED', [], low).valid).toBe(true);
    expect(isCommandStillValid(shown, at(99.9), 'CLOSED', [], low).valid).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { MULTIPLIER_GUARD_WINDOW_SEC, evaluateMintSafety } from './safety.js';
import type { DecodedMintState } from './safety.js';

const EFFECTIVE_TS = 1_800_000_000;

function state(overrides: Partial<DecodedMintState> = {}): DecodedMintState {
  return {
    mint: 'Mint1111111111111111111111111111111111111111',
    isToken2022: true,
    decimals: 8,
    paused: false,
    scaledUiAmount: null,
    permanentDelegate: null,
    transferHookProgramId: null,
    ...overrides,
  };
}

function scaled(effectiveTs: number | bigint, multiplier = 1, newMultiplier = 2) {
  return {
    multiplier,
    newMultiplier,
    newMultiplierEffectiveTimestamp: BigInt(effectiveTs),
  };
}

describe('evaluateMintSafety', () => {
  it('uses a 15 minute guard window', () => {
    expect(MULTIPLIER_GUARD_WINDOW_SEC).toBe(900);
  });

  it('allows trading a mint with no pause and no scaled UI amount, with multiplier 1', () => {
    const report = evaluateMintSafety(
      state({
        permanentDelegate: 'Delegate',
        transferHookProgramId: 'Hook',
      }),
      EFFECTIVE_TS,
    );

    expect(report).toEqual({
      mint: 'Mint1111111111111111111111111111111111111111',
      isToken2022: true,
      decimals: 8,
      isPaused: false,
      inMultiplierTransitionWindow: false,
      activeMultiplier: 1,
      permanentDelegate: 'Delegate',
      transferHookProgramId: 'Hook',
      canTrade: true,
    });
    expect(report).not.toHaveProperty('blockReason');
  });

  it('blocks a paused mint with MINT_PAUSED_BY_ISSUER', () => {
    const report = evaluateMintSafety(state({ paused: true }), EFFECTIVE_TS);

    expect(report.isPaused).toBe(true);
    expect(report.canTrade).toBe(false);
    expect(report.blockReason).toBe('MINT_PAUSED_BY_ISSUER');
  });

  describe('active multiplier', () => {
    it('uses the current multiplier before the effective timestamp', () => {
      const report = evaluateMintSafety(
        state({ scaledUiAmount: scaled(EFFECTIVE_TS, 1.5, 3) }),
        EFFECTIVE_TS - 1,
      );
      expect(report.activeMultiplier).toBe(1.5);
    });

    it('uses the new multiplier exactly at the effective timestamp', () => {
      const report = evaluateMintSafety(
        state({ scaledUiAmount: scaled(EFFECTIVE_TS, 1.5, 3) }),
        EFFECTIVE_TS,
      );
      expect(report.activeMultiplier).toBe(3);
    });

    it('uses the new multiplier after the effective timestamp', () => {
      const report = evaluateMintSafety(
        state({ scaledUiAmount: scaled(EFFECTIVE_TS, 1.5, 3) }),
        EFFECTIVE_TS + 10_000,
      );
      expect(report.activeMultiplier).toBe(3);
    });
  });

  describe('multiplier transition window', () => {
    it.each([
      ['exactly 900s before', -900],
      ['1s before', -1],
      ['at the effective timestamp', 0],
      ['1s after', 1],
      ['exactly 900s after', 900],
    ])('blocks trading %s the change', (_label, offset) => {
      const report = evaluateMintSafety(
        state({ scaledUiAmount: scaled(EFFECTIVE_TS) }),
        EFFECTIVE_TS + offset,
      );

      expect(report.inMultiplierTransitionWindow).toBe(true);
      expect(report.canTrade).toBe(false);
      expect(report.blockReason).toBe('MULTIPLIER_TRANSITION_WINDOW');
    });

    it.each([
      ['901s before', -901],
      ['901s after', 901],
    ])('allows trading %s the change', (_label, offset) => {
      const report = evaluateMintSafety(
        state({ scaledUiAmount: scaled(EFFECTIVE_TS) }),
        EFFECTIVE_TS + offset,
      );

      expect(report.inMultiplierTransitionWindow).toBe(false);
      expect(report.canTrade).toBe(true);
      expect(report.blockReason).toBeUndefined();
    });

    it('never opens a window when no change is scheduled (effective timestamp 0)', () => {
      const report = evaluateMintSafety(state({ scaledUiAmount: scaled(0, 1.25, 1.25) }), 0);

      expect(report.inMultiplierTransitionWindow).toBe(false);
      expect(report.canTrade).toBe(true);
      expect(report.activeMultiplier).toBe(1.25);
    });

    it('ignores a window for a mint without the scaled UI amount extension', () => {
      const report = evaluateMintSafety(state(), 0);
      expect(report.inMultiplierTransitionWindow).toBe(false);
    });
  });

  it('reports MINT_PAUSED_BY_ISSUER when the mint is paused inside a transition window', () => {
    const report = evaluateMintSafety(
      state({ paused: true, scaledUiAmount: scaled(EFFECTIVE_TS) }),
      EFFECTIVE_TS,
    );

    expect(report.isPaused).toBe(true);
    expect(report.inMultiplierTransitionWindow).toBe(true);
    expect(report.canTrade).toBe(false);
    expect(report.blockReason).toBe('MINT_PAUSED_BY_ISSUER');
  });

  it('passes legacy mint fields through unchanged', () => {
    const report = evaluateMintSafety(state({ isToken2022: false, decimals: 6 }), EFFECTIVE_TS);
    expect(report).toMatchObject({ isToken2022: false, decimals: 6, canTrade: true });
  });
});

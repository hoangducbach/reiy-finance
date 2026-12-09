import type { TokenSafetyReport } from '@reiy/core';
import { describe, expect, it } from 'vitest';
import { describeSafety, multiplierText, SAFETY_TEXT, type SafetyLine } from './safety-text';

const MINT = 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4';

function report(overrides: Partial<TokenSafetyReport> = {}): TokenSafetyReport {
  return {
    mint: MINT,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: null,
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
}

function summary(lines: SafetyLine[]): [SafetyLine['id'], SafetyLine['tone']][] {
  return lines.map((line) => [line.id, line.tone]);
}

describe('describeSafety', () => {
  it('says OK to trade for a clean token', () => {
    expect(describeSafety(report())).toEqual([{ id: 'ok', tone: 'ok', text: SAFETY_TEXT.ok }]);
  });

  it('explains a paused mint as blocking', () => {
    const lines = describeSafety(
      report({ isPaused: true, canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    );
    expect(lines).toEqual([
      { id: 'paused', tone: 'blocking', text: 'Trading is paused by the issuer.' },
    ]);
  });

  it('explains the multiplier window as blocking', () => {
    const lines = describeSafety(
      report({
        inMultiplierTransitionWindow: true,
        canTrade: false,
        blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
      }),
    );
    expect(lines).toEqual([
      {
        id: 'multiplier-window',
        tone: 'blocking',
        text: 'The share multiplier is changing; trading is blocked for 15 minutes around the change.',
      },
    ]);
  });

  it('lists both blocking reasons, paused first', () => {
    const lines = describeSafety(
      report({ isPaused: true, inMultiplierTransitionWindow: true, canTrade: false }),
    );
    expect(summary(lines)).toEqual([
      ['paused', 'blocking'],
      ['multiplier-window', 'blocking'],
    ]);
  });

  it('never says OK next to a blocking flag, even if canTrade is true', () => {
    expect(summary(describeSafety(report({ isPaused: true, canTrade: true })))).toEqual([
      ['paused', 'blocking'],
    ]);
  });

  it('says blocked when canTrade is false for an unknown reason', () => {
    expect(describeSafety(report({ canTrade: false }))).toEqual([
      { id: 'blocked', tone: 'blocking', text: 'Trading is blocked right now.' },
    ]);
  });

  it('shows a multiplier other than 1', () => {
    const lines = describeSafety(report({ activeMultiplier: 1.05 }));
    expect(lines).toContainEqual({
      id: 'multiplier',
      tone: 'notice',
      text: '1 token = 1.05 shares.',
    });
  });

  it('hides a multiplier of exactly 1', () => {
    expect(describeSafety(report({ activeMultiplier: 1 })).map((l) => l.id)).not.toContain(
      'multiplier',
    );
  });

  it('explains the permanent delegate', () => {
    const lines = describeSafety(report({ permanentDelegate: 'Dele1111111111111111111111111111' }));
    expect(lines).toContainEqual({
      id: 'delegate',
      tone: 'notice',
      text: 'The issuer can move or burn this token in any wallet (a legal requirement for tokenized securities).',
    });
  });

  it('explains the transfer hook', () => {
    const lines = describeSafety(
      report({ transferHookProgramId: 'Hook111111111111111111111111111' }),
    );
    expect(lines).toContainEqual({
      id: 'hook',
      tone: 'notice',
      text: 'Every transfer runs an issuer check program.',
    });
  });

  it('orders every field: blocking, verdict, then notices', () => {
    const lines = describeSafety(
      report({
        isPaused: true,
        inMultiplierTransitionWindow: true,
        canTrade: false,
        activeMultiplier: 2,
        permanentDelegate: 'Dele1111111111111111111111111111',
        transferHookProgramId: 'Hook111111111111111111111111111',
      }),
    );
    expect(summary(lines)).toEqual([
      ['paused', 'blocking'],
      ['multiplier-window', 'blocking'],
      ['multiplier', 'notice'],
      ['delegate', 'notice'],
      ['hook', 'notice'],
    ]);
  });

  it('keeps notices after OK for a tradable token with extensions', () => {
    const lines = describeSafety(
      report({
        activeMultiplier: 0.5,
        permanentDelegate: 'Dele1111111111111111111111111111',
        transferHookProgramId: 'Hook111111111111111111111111111',
      }),
    );
    expect(summary(lines)).toEqual([
      ['ok', 'ok'],
      ['multiplier', 'notice'],
      ['delegate', 'notice'],
      ['hook', 'notice'],
    ]);
  });

  it('only uses the blocking tone for blocking states', () => {
    const lines = describeSafety(
      report({
        activeMultiplier: 3,
        permanentDelegate: 'Dele1111111111111111111111111111',
        transferHookProgramId: 'Hook111111111111111111111111111',
      }),
    );
    expect(lines.some((line) => line.tone === 'blocking')).toBe(false);
  });

  it('ignores a non-finite multiplier', () => {
    expect(describeSafety(report({ activeMultiplier: Number.NaN })).map((l) => l.id)).toEqual([
      'ok',
    ]);
  });
});

describe('multiplierText', () => {
  it('uses the singular for one share', () => {
    expect(multiplierText(1)).toBe('1 token = 1 share.');
    expect(multiplierText(1.5)).toBe('1 token = 1.5 shares.');
  });
});

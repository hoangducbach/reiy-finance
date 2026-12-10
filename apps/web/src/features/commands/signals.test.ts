import type { SignalConfidence } from '@reiy/core';
import { describe, expect, it } from 'vitest';
import { makeCommand } from './testing';
import {
  buySignals,
  confidenceHint,
  confidenceTagText,
  impactPctText,
  impactText,
  sigmaText,
  sizeText,
} from './signals';

const RARE: SignalConfidence = {
  level: 'rare',
  sigma: 2.149,
  percentile: 95.2,
  sessions: 21,
  meanPremiumPct: -0.1,
  stdPremiumPct: 0.4,
};

describe('signal text', () => {
  it('formats the size in whole dollars', () => {
    expect(sizeText(3_200)).toBe('Size ≤ $3,200');
    expect(sizeText(62)).toBe('Size ≤ $62');
    expect(sizeText(0)).toBe('Size < $1');
  });

  it('keeps small impacts from reading as zero', () => {
    expect(impactPctText(0.0008)).toBe('<0.01%');
    expect(impactPctText(0.04)).toBe('0.04%');
    expect(impactPctText(0.0799)).toBe('0.08%');
    expect(impactPctText(0.25)).toBe('0.3%');
    expect(impactText(makeCommand(), 0.1)).toBe('impact 0.1% at $20');
  });

  it('labels the confidence in words, with sigma', () => {
    expect(confidenceTagText(RARE)).toBe('Rare · 2.1σ');
    expect(sigmaText(-0.44)).toBe('−0.4σ');
    expect(sigmaText(-0.01)).toBe('0.0σ');
    expect(confidenceHint(RARE)).toBe(
      "Today's discount is 2.1 standard deviations deeper than this token's usual gap over the last 21 NYSE sessions, and deeper than on 95% of them.",
    );
    expect(confidenceHint({ ...RARE, level: 'common', sigma: -0.5 })).toContain('shallower');
  });
});

describe('buySignals', () => {
  it('is null for non-buy commands and for buys without sizing or confidence', () => {
    expect(buySignals(makeCommand())).toBeNull();
    expect(
      buySignals(
        makeCommand({
          type: 'off_hours_gap',
          action: { kind: 'view' },
          metrics: { ...makeCommand().metrics, maxSizeUsd: 100 },
        }),
      ),
    ).toBeNull();
  });

  it('keeps what a buy carries', () => {
    const command = makeCommand({
      metrics: { ...makeCommand().metrics, maxSizeUsd: 12_000, impactAt20Pct: null },
    });
    expect(buySignals(command)).toEqual({ maxSizeUsd: 12_000, impactPct: null, confidence: null });
  });
});

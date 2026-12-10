import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import { whySentence } from './why';

describe('whySentence', () => {
  it('explains a buy with the price, the gap, the dated close and the liquidity in one sentence', () => {
    const sentence = whySentence(makeCommand());
    expect(sentence).toBe(
      "SPYX costs $594.00, 1.0% less than S&P 500 ETF's NYSE close of $600.00 on Dec 8, and $5.0M is available to trade.",
    );
    expect(sentence.match(/\./g)?.length).toBeGreaterThan(0);
    expect(sentence.trim().split(/(?<=\.)\s+(?=[A-Z])/)).toHaveLength(1);
  });

  it('adds one clause when the discount is rare or uncommon, none when common or unknown', () => {
    const withConfidence = (level: 'rare' | 'uncommon' | 'common', percentile: number) =>
      makeCommand({
        metrics: {
          ...makeCommand().metrics,
          confidence: {
            level,
            sigma: 2.1,
            percentile,
            sessions: 21,
            meanPremiumPct: 0,
            stdPremiumPct: 0.4,
          },
        },
      });
    expect(whySentence(withConfidence('rare', 100))).toBe(
      "SPYX costs $594.00, 1.0% less than S&P 500 ETF's NYSE close of $600.00 on Dec 8, and $5.0M is available to trade; none of the last 21 NYSE sessions saw a gap this deep.",
    );
    expect(whySentence(withConfidence('uncommon', 85.7))).toMatch(
      /; only 3 of the last 21 NYSE sessions saw a gap this deep\.$/,
    );
    expect(whySentence(withConfidence('common', 40))).not.toContain('sessions');
    expect(whySentence(makeCommand())).not.toContain('sessions');
  });

  it('says which way an off-hours gap goes', () => {
    const gap = makeCommand({
      type: 'off_hours_gap',
      action: { kind: 'view' },
      metrics: { ...makeCommand().metrics, premiumPct: 2.04 },
    });
    expect(whySentence(gap)).toBe(
      'The NYSE is closed, and SPYX has moved 2.0% above its last close ($600.00 on Dec 8).',
    );
  });

  it('explains safety alerts and take-profit without numbers it does not have', () => {
    expect(whySentence(makeCommand({ type: 'safety_alert', action: { kind: 'view' } }))).toMatch(
      /^Reiy checks every token before a trade; SPYX fails that check/,
    );
    expect(whySentence(makeCommand({ type: 'take_profit', action: { kind: 'sell' } }))).toMatch(
      /^Your SPYX is worth more than you paid/,
    );
  });

  it('falls back to a plain sentence when the close is unknown', () => {
    const command = makeCommand({
      metrics: { ...makeCommand().metrics, referenceCloseUsd: null, referenceDate: null },
    });
    expect(whySentence(command)).toBe("SPYX trades below S&P 500 ETF's last NYSE close.");
  });
});

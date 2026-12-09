import { describe, expect, it } from 'vitest';
import { chooseBestQuote } from './quotes.js';
import { explainChoice } from './templates.js';

const quote = (mint: string, outRawAmount: string, decimals = 8, activeMultiplier = 1) => ({
  mint,
  outRawAmount,
  decimals,
  activeMultiplier,
});

describe('chooseBestQuote', () => {
  it('compares shares across different decimals', () => {
    const result = chooseBestQuote([quote('A', '1000000', 6), quote('B', '101000000', 8)]);
    expect(result.chosen.mint).toBe('B');
    expect(result.candidates.map((c) => c.shares)).toEqual(['1', '1.01']);
    expect(result.candidates.map((c) => c.chosenAdvantagePct)).toEqual([1, 0]);
  });

  it('applies the active multiplier', () => {
    const result = chooseBestQuote([
      quote('A', '104000000', 8, 1),
      quote('B', '100000000', 8, 1.05),
    ]);
    expect(result.chosen.mint).toBe('B');
    expect(result.chosen.shares).toBe('1.05');
    expect(result.candidates[0]?.chosenAdvantagePct).toBeCloseTo(0.961538, 6);
  });

  it('lets a multiplier outweigh more raw units', () => {
    const result = chooseBestQuote([quote('A', '200000000', 8, 0.5), quote('B', '100000001', 8)]);
    expect(result.chosen.mint).toBe('B');
    expect(result.candidates[0]?.shares).toBe('1');
  });

  it('separates raw amounts beyond float precision', () => {
    const big = '123456789012345678901234567890';
    const bigger = '123456789012345678901234567891';
    expect(Number(big)).toBe(Number(bigger));
    const result = chooseBestQuote([quote('A', big, 9), quote('B', bigger, 9)]);
    expect(result.chosen.mint).toBe('B');
    expect(result.candidates.map((c) => c.shares)).toEqual([
      '123456789012345678901.23456789',
      '123456789012345678901.234567891',
    ]);
  });

  it('keeps the first candidate on a tie', () => {
    const result = chooseBestQuote([quote('A', '100', 2), quote('B', '1000', 3)]);
    expect(result.chosen.mint).toBe('A');
    expect(result.candidates.map((c) => c.chosenAdvantagePct)).toEqual([0, 0]);
  });

  it('keeps extra candidate fields and reports zero output', () => {
    const result = chooseBestQuote([
      { ...quote('A', '0', 6), symbol: 'NVDAon' },
      { ...quote('B', '5', 0), symbol: 'NVDAx' },
    ]);
    expect(result.chosen).toMatchObject({ symbol: 'NVDAx', shares: '5' });
    expect(result.candidates[0]).toMatchObject({ shares: '0', chosenAdvantagePct: null });
  });

  it.each([
    [[]],
    [[quote('A', '-1')]],
    [[quote('A', '1.5')]],
    [[quote('A', '1e9')]],
    [[quote('A', '1', -1)]],
    [[quote('A', '1', 1.5)]],
    [[quote('A', '1', 8, 0)]],
    [[quote('A', '1', 8, Number.NaN)]],
  ])('rejects %j', (candidates) => {
    expect(() => chooseBestQuote(candidates)).toThrow(RangeError);
  });

  it('feeds the explanation template', () => {
    const result = chooseBestQuote([
      { ...quote('A', '100000000'), symbol: 'NVDAon' },
      { ...quote('B', '100400000'), symbol: 'NVDAx' },
    ]);
    const runnerUp = result.candidates[0];
    expect(
      explainChoice({
        assetName: 'NVIDIA',
        amountUsd: '20',
        chosenSymbol: result.chosen.symbol,
        runnerUp: runnerUp
          ? { symbol: runnerUp.symbol, chosenAdvantagePct: runnerUp.chosenAdvantagePct ?? 0 }
          : null,
      }),
    ).toBe('NVDAx gives 0.4% more NVIDIA shares than NVDAon for $20 after fees.');
  });
});

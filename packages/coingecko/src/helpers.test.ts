import { describe, expect, it } from 'vitest';
import { COINGECKO_ATTRIBUTION } from './index.js';
import {
  SOLANA_PLATFORM_KEY,
  formatUnits,
  getSolanaTokens,
  isSolanaAddress,
  walletBalanceAmount,
} from './helpers.js';
import type { RwaToken } from './types.js';

const FAKE_SOLANA_MINT_A = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const FAKE_SOLANA_MINT_B = 'gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo';

describe('getSolanaTokens', () => {
  it('keeps only tokens with a Solana platform entry and resolves the mint', () => {
    const tokens: RwaToken[] = [
      { id: 'xstocks-nvda', platforms: { [SOLANA_PLATFORM_KEY]: FAKE_SOLANA_MINT_A } },
      {
        id: 'ondo-nvda',
        platforms: { ethereum: '0xabc', solana: { contract_address: FAKE_SOLANA_MINT_B } },
      },
      { id: 'evm-only', platforms: { ethereum: '0xdef' } },
      { id: 'no-platforms' },
      { id: 'empty-solana', platforms: { solana: '' } },
      { id: 'null-solana', platforms: { solana: null } },
    ];
    const result = getSolanaTokens({ tokens });
    expect(result.map((t) => [t.id, t.solanaMint])).toEqual([
      ['xstocks-nvda', FAKE_SOLANA_MINT_A],
      ['ondo-nvda', FAKE_SOLANA_MINT_B],
    ]);
  });

  it('returns an empty list when the detail has no tokens', () => {
    expect(getSolanaTokens({})).toEqual([]);
  });
});

describe('walletBalanceAmount', () => {
  it('uses balance when present', () => {
    expect(walletBalanceAmount({ balance: '12.5', balance_raw: '12500000', decimals: 6 })).toBe(
      '12.5',
    );
  });

  it('falls back to balance_raw / 10^decimals when balance is null', () => {
    expect(walletBalanceAmount({ balance: null, balance_raw: '12500000', decimals: 6 })).toBe(
      '12.5',
    );
    expect(walletBalanceAmount({ balance: null, balance_raw: '5', decimals: 9 })).toBe(
      '0.000000005',
    );
    expect(walletBalanceAmount({ balance: null, balance_raw: '42', decimals: 0 })).toBe('42');
  });

  it('keeps full precision for raw values beyond Number.MAX_SAFE_INTEGER', () => {
    expect(
      walletBalanceAmount({
        balance: null,
        balance_raw: '123456789012345678901234567890',
        decimals: 9,
      }),
    ).toBe('123456789012345678901.23456789');
  });

  it('returns null when neither balance nor a usable raw amount exists', () => {
    expect(walletBalanceAmount({ balance: null, balance_raw: null, decimals: 6 })).toBeNull();
    expect(walletBalanceAmount({ balance: null, balance_raw: '1.5', decimals: 6 })).toBeNull();
    expect(walletBalanceAmount({ balance: null, balance_raw: '100', decimals: null })).toBeNull();
  });
});

describe('formatUnits', () => {
  it('formats zero and negative values', () => {
    expect(formatUnits('0', 6)).toBe('0');
    expect(formatUnits(-1500000n, 6)).toBe('-1.5');
  });
});

describe('isSolanaAddress', () => {
  it('accepts base58 addresses and rejects other strings', () => {
    expect(isSolanaAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe(true);
    expect(isSolanaAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe(false);
    expect(isSolanaAddress('')).toBe(false);
    expect(isSolanaAddress('short')).toBe(false);
    expect(isSolanaAddress(42)).toBe(false);
  });
});

describe('attribution', () => {
  it('re-exports the CoinGecko attribution text', () => {
    expect(COINGECKO_ATTRIBUTION).toBe('Powered by CoinGecko API');
  });
});

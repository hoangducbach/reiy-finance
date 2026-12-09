import { CoinGeckoInputError } from '@reiy/coingecko';
import type {
  OnchainTokenInfoResponse,
  OnchainTokenPrices,
  OnchainTopHoldersResponse,
} from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { MINT, MINT_2, fakeCoinGecko, get, readJson } from './testing';
import {
  handleTokenHolders,
  handleTokenInfo,
  handleTokenPrices,
  handleTokenSafety,
} from './tokens';

const ATTRIBUTION = 'Powered by CoinGecko API';
const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
/** Base58 that passes the address regex but decodes to 43 bytes, not a 32-byte key. */
const NOT_A_PUBKEY = '1'.repeat(43);

/** An initialized legacy SPL Token mint account (82 bytes) with the given decimals. */
function legacyMintAccount(decimals: number) {
  const data = Buffer.alloc(82);
  data[44] = decimals; // after mintAuthority option (4), mintAuthority (32) and supply (8)
  data[45] = 1; // isInitialized
  return { owner: TOKEN_PROGRAM_ID, data, executable: false, lamports: 1 };
}

const INFO: OnchainTokenInfoResponse = {
  data: {
    id: `solana_${MINT}`,
    type: 'token',
    attributes: {
      address: MINT,
      name: 'NVIDIA xStock',
      symbol: 'NVDAx',
      decimals: 8,
      coingecko_coin_id: null,
      image_url: null,
      gt_score: 80,
      mint_authority: 'no',
      freeze_authority: 'no',
      is_honeypot: false,
    },
  },
};

const HOLDERS: OnchainTopHoldersResponse = {
  data: {
    id: `solana_${MINT}`,
    type: 'top_holder',
    attributes: { holders: [], last_updated_at: '2026-12-09T00:00:00Z' },
  },
};

const PRICES: OnchainTokenPrices = {
  token_prices: { [MINT]: '180.1' },
  total_reserve_in_usd: { [MINT]: '1000000' },
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('handleTokenSafety', () => {
  function setup() {
    const getAccountInfo = vi.fn<Connection['getAccountInfo']>();
    const now = vi.fn(() => Date.UTC(2026, 11, 9));
    const solana = { getAccountInfo } as unknown as Connection;
    const call = withErrorHandling((request: Request, params: { mint: string }) =>
      handleTokenSafety(request, params, { solana, now }),
    );
    return { getAccountInfo, now, call };
  }

  it('returns the live safety report, never cached and without attribution', async () => {
    const { getAccountInfo, now, call } = setup();
    getAccountInfo.mockResolvedValue(legacyMintAccount(6));
    const response = await call(get(`/api/rwa/tokens/${MINT}/safety`), { mint: MINT });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await readJson(response)).toEqual({
      data: {
        mint: MINT,
        isToken2022: false,
        decimals: 6,
        isPaused: false,
        inMultiplierTransitionWindow: false,
        activeMultiplier: 1,
        permanentDelegate: null,
        transferHookProgramId: null,
        canTrade: true,
      },
    });
    expect(getAccountInfo).toHaveBeenCalledWith(new PublicKey(MINT), 'confirmed');
    expect(now).toHaveBeenCalled();
  });

  it('rejects a non-base58 mint with 400 before any RPC call', async () => {
    const { getAccountInfo, call } = setup();
    const response = await call(get('/api/rwa/tokens/0xabc/safety'), { mint: '0xabc' });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.details?.[0]?.path).toBe('mint');
    expect(getAccountInfo).not.toHaveBeenCalled();
  });

  it('maps InvalidMintAddressError to 400', async () => {
    const { getAccountInfo, call } = setup();
    const response = await call(get(`/api/rwa/tokens/${NOT_A_PUBKEY}/safety`), {
      mint: NOT_A_PUBKEY,
    });

    expect(response.status).toBe(400);
    const body = await readJson(response);
    expect(body.error?.code).toBe('BAD_REQUEST');
    expect(body.error?.message).toContain('Invalid mint address');
    expect(getAccountInfo).not.toHaveBeenCalled();
  });

  it('maps MintAccountNotFoundError to 404', async () => {
    const { getAccountInfo, call } = setup();
    getAccountInfo.mockResolvedValue(null);
    const response = await call(get(`/api/rwa/tokens/${MINT}/safety`), { mint: MINT });

    expect(response.status).toBe(404);
    expect((await readJson(response)).error?.code).toBe('NOT_FOUND');
  });

  it('maps an RPC failure to 502', async () => {
    const { getAccountInfo, call } = setup();
    getAccountInfo.mockRejectedValue(new Error('fetch failed'));
    const response = await call(get(`/api/rwa/tokens/${MINT}/safety`), { mint: MINT });

    expect(response.status).toBe(502);
    expect((await readJson(response)).error?.code).toBe('UPSTREAM_ERROR');
  });
});

describe('handleTokenInfo', () => {
  function setup() {
    const coingecko = fakeCoinGecko();
    coingecko.onchainTokenInfo.mockResolvedValue(INFO);
    const call = withErrorHandling((request: Request, params: { mint: string }) =>
      handleTokenInfo(request, params, { coingecko }),
    );
    return { coingecko, call };
  }

  it('returns the token info resource with attribution and a 300 s cache', async () => {
    const { coingecko, call } = setup();
    const response = await call(get(`/api/rwa/tokens/${MINT}/info`), { mint: MINT });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=300',
    );
    expect(await readJson(response)).toEqual({ data: INFO.data, attribution: ATTRIBUTION });
    expect(coingecko.onchainTokenInfo).toHaveBeenCalledWith(MINT);
  });

  it('rejects an invalid mint with 400', async () => {
    const { coingecko, call } = setup();
    const response = await call(get('/api/rwa/tokens/nope/info'), { mint: 'nope' });

    expect(response.status).toBe(400);
    expect(coingecko.onchainTokenInfo).not.toHaveBeenCalled();
  });

  it('maps an upstream 404 to 404 without attribution', async () => {
    const { coingecko, call } = setup();
    coingecko.onchainTokenInfo.mockRejectedValue(new UpstreamError('coingecko', 404, 'nope'));
    const response = await call(get(`/api/rwa/tokens/${MINT}/info`), { mint: MINT });

    expect(response.status).toBe(404);
    expect((await readJson(response)).attribution).toBeUndefined();
  });
});

describe('handleTokenHolders', () => {
  function setup() {
    const coingecko = fakeCoinGecko();
    coingecko.onchainTopHolders.mockResolvedValue(HOLDERS);
    const call = withErrorHandling((request: Request, params: { mint: string }) =>
      handleTokenHolders(request, params, { coingecko }),
    );
    return { coingecko, call };
  }

  it('returns top holders with attribution and a 600 s cache', async () => {
    const { coingecko, call } = setup();
    const response = await call(get(`/api/rwa/tokens/${MINT}/holders`), { mint: MINT });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=600, stale-while-revalidate=600',
    );
    expect(await readJson(response)).toEqual({ data: HOLDERS.data, attribution: ATTRIBUTION });
    // No params: the client asks for the Solana maximum of 40 holders.
    expect(coingecko.onchainTopHolders).toHaveBeenCalledWith(MINT);
  });

  it('rejects an invalid mint with 400', async () => {
    const { coingecko, call } = setup();
    const response = await call(get('/api/rwa/tokens/x/holders'), { mint: 'O0Il' });

    expect(response.status).toBe(400);
    expect(coingecko.onchainTopHolders).not.toHaveBeenCalled();
  });

  it('maps an upstream 429 to 429', async () => {
    const { coingecko, call } = setup();
    coingecko.onchainTopHolders.mockRejectedValue(new UpstreamError('coingecko', 429, 'slow'));
    const response = await call(get(`/api/rwa/tokens/${MINT}/holders`), { mint: MINT });

    expect(response.status).toBe(429);
  });
});

describe('handleTokenPrices', () => {
  function setup() {
    const coingecko = fakeCoinGecko();
    coingecko.onchainTokenPrices.mockResolvedValue(PRICES);
    const call = withErrorHandling((request: Request) => handleTokenPrices(request, { coingecko }));
    return { coingecko, call };
  }

  /** `count` distinct valid base58 addresses. */
  function distinctMints(count: number): string[] {
    return Array.from({ length: count }, (_, i) =>
      new PublicKey(Uint8Array.from({ length: 32 }, (_, j) => (j === 0 ? i + 1 : 7))).toBase58(),
    );
  }

  it('returns prices with attribution and a 15 s cache', async () => {
    const { coingecko, call } = setup();
    const response = await call(get(`/api/rwa/tokens/prices?mints=${MINT},${MINT_2}`));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=15, stale-while-revalidate=15',
    );
    expect(await readJson(response)).toEqual({ data: PRICES, attribution: ATTRIBUTION });
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([MINT, MINT_2]);
  });

  it('trims, drops empty entries and removes duplicates', async () => {
    const { coingecko, call } = setup();
    const response = await call(
      get(`/api/rwa/tokens/prices?mints=${MINT},%20${MINT_2}%20,,${MINT},`),
    );

    expect(response.status).toBe(200);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([MINT, MINT_2]);
  });

  it('accepts 100 mints, and 101 entries that dedupe to 100', async () => {
    const { coingecko, call } = setup();
    const mints = distinctMints(100);
    expect((await call(get(`/api/rwa/tokens/prices?mints=${mints.join(',')}`))).status).toBe(200);
    expect(coingecko.onchainTokenPrices).toHaveBeenLastCalledWith(mints);

    const withDuplicate = [...mints, mints[0]].join(',');
    expect((await call(get(`/api/rwa/tokens/prices?mints=${withDuplicate}`))).status).toBe(200);
  });

  it('rejects 101 distinct mints with 400', async () => {
    const { coingecko, call } = setup();
    const response = await call(
      get(`/api/rwa/tokens/prices?mints=${distinctMints(101).join(',')}`),
    );

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.details?.[0]?.path).toBe('mints');
    expect(coingecko.onchainTokenPrices).not.toHaveBeenCalled();
  });

  it.each(['', '?mints=', '?mints=,,', `?mints=${MINT},0xabc`, `?mint=${MINT}`])(
    'rejects %j with 400',
    async (query) => {
      const { coingecko, call } = setup();
      const response = await call(get(`/api/rwa/tokens/prices${query}`));

      expect(response.status).toBe(400);
      const body = await readJson(response);
      expect(body.error?.code).toBe('BAD_REQUEST');
      expect(body.error?.details?.[0]?.path).toMatch(/^mints/);
      expect(coingecko.onchainTokenPrices).not.toHaveBeenCalled();
    },
  );

  it('maps a CoinGeckoInputError to 400', async () => {
    const { coingecko, call } = setup();
    coingecko.onchainTokenPrices.mockRejectedValue(new CoinGeckoInputError('bad address'));
    const response = await call(get(`/api/rwa/tokens/prices?mints=${MINT}`));

    expect(response.status).toBe(400);
  });
});

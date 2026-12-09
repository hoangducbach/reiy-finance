import { describe, expect, it } from 'vitest';
import { bff, expectApiError, freshAddress, mock, rpcCalls } from '../support/client';
import {
  ATTRIBUTION,
  PAUSED_MINT,
  UNKNOWN_MINT,
  USDC_MINT,
  XSTOCK_MINT,
  catalog,
} from '../support/fixtures';
import type { DataBody, TokenSafetyReport } from '../support/types';

describe('GET /api/rwa/tokens/{mint}/safety', () => {
  it('reports a tradable Token-2022 xStock mint', async () => {
    const response = await bff<DataBody<TokenSafetyReport>>(
      `/api/rwa/tokens/${XSTOCK_MINT}/safety`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      mint: XSTOCK_MINT,
      isToken2022: true,
      decimals: 8,
      isPaused: false,
      inMultiplierTransitionWindow: false,
      activeMultiplier: 1,
      permanentDelegate: null,
      transferHookProgramId: null,
      canTrade: true,
    });
  });

  it('reports a legacy SPL mint', async () => {
    const response = await bff<DataBody<TokenSafetyReport>>(`/api/rwa/tokens/${USDC_MINT}/safety`);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ isToken2022: false, decimals: 6, canTrade: true });
  });

  it('reports a paused mint as not tradable (200, not an error)', async () => {
    const response = await bff<DataBody<TokenSafetyReport>>(
      `/api/rwa/tokens/${PAUSED_MINT}/safety`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      isPaused: true,
      canTrade: false,
      blockReason: 'MINT_PAUSED_BY_ISSUER',
    });
  });

  it('is never cached: every request reads the mint from RPC', async () => {
    const since = await mock.mark();
    const first = await bff(`/api/rwa/tokens/${XSTOCK_MINT}/safety`);
    const second = await bff(`/api/rwa/tokens/${XSTOCK_MINT}/safety`);
    expect(first.headers.get('cache-control')).toMatch(/no-store/);
    expect(second.status).toBe(200);

    const reads = rpcCalls(await mock.requests({ since }), 'getAccountInfo');
    expect(reads).toHaveLength(2);
    expect((reads[0]?.body as { params: unknown[] }).params[0]).toBe(XSTOCK_MINT);
  });

  it('maps an unknown mint account to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/rwa/tokens/${UNKNOWN_MINT}/safety`), 404, 'NOT_FOUND');
  });

  it('rejects an invalid address with 400 before any RPC call', async () => {
    const since = await mock.mark();
    expectApiError(await bff('/api/rwa/tokens/not-a-mint/safety'), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since })).toEqual([]);
  });
});

describe('GET /api/rwa/tokens/{mint}/info', () => {
  it('returns the onchain token info with attribution', async () => {
    const response = await bff<DataBody<{ id: string; attributes: { address: string } }>>(
      `/api/rwa/tokens/${XSTOCK_MINT}/info`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/\S/);
    expect(response.body.attribution).toBe(ATTRIBUTION);
    expect(response.body.data).toMatchObject({
      id: `solana_${XSTOCK_MINT}`,
      type: 'token',
      attributes: { address: XSTOCK_MINT, symbol: 'NVDAX', decimals: 8 },
    });
  });

  it('calls /onchain/networks/solana/tokens/{mint}/info', async () => {
    // A fresh mint is never cached (and 404s), so the upstream call is always visible.
    const mint = freshAddress();
    const since = await mock.mark();
    expectApiError(await bff(`/api/rwa/tokens/${mint}/info`), 404, 'NOT_FOUND');
    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls.map((c) => c.path)).toEqual([`/onchain/networks/solana/tokens/${mint}/info`]);
  });

  it('maps an unknown token to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/rwa/tokens/${UNKNOWN_MINT}/info`), 404, 'NOT_FOUND');
  });

  it('rejects an invalid address with 400', async () => {
    expectApiError(await bff('/api/rwa/tokens/0OIl/info'), 400, 'BAD_REQUEST');
  });
});

describe('GET /api/rwa/tokens/{mint}/holders', () => {
  it('returns the top 40 holders with attribution', async () => {
    const response = await bff<DataBody<{ attributes: { holders: { rank: number }[] } }>>(
      `/api/rwa/tokens/${XSTOCK_MINT}/holders`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/\S/);
    expect(response.body.attribution).toBe(ATTRIBUTION);
    expect(response.body.data.attributes.holders).toHaveLength(40);
  });

  it('always asks upstream for holders=40', async () => {
    const mint = freshAddress();
    const since = await mock.mark();
    expectApiError(await bff(`/api/rwa/tokens/${mint}/holders`), 404, 'NOT_FOUND');
    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: `/onchain/networks/solana/tokens/${mint}/top_holders`,
      query: { holders: '40' },
    });
  });

  it('maps an unknown token to 404', async () => {
    expectApiError(await bff(`/api/rwa/tokens/${UNKNOWN_MINT}/holders`), 404, 'NOT_FOUND');
  });
});

describe('GET /api/rwa/tokens/prices', () => {
  type Prices = DataBody<{
    token_prices: Record<string, string | null>;
    total_reserve_in_usd: Record<string, string | null>;
  }>;

  it('returns prices keyed by mint with attribution', async () => {
    const response = await bff<Prices>(`/api/rwa/tokens/prices?mints=${XSTOCK_MINT},${USDC_MINT}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/\S/);
    expect(response.body.attribution).toBe(ATTRIBUTION);
    expect(response.body.data.token_prices).toMatchObject({
      [XSTOCK_MINT]: catalog.prices.xstock,
      [USDC_MINT]: catalog.prices.usdc,
    });
    expect(response.body.data.total_reserve_in_usd).toHaveProperty(XSTOCK_MINT);
  });

  it('splits more than 30 mints into several upstream requests', async () => {
    const mints = [XSTOCK_MINT, ...Array.from({ length: 34 }, freshAddress)];
    const since = await mock.mark();
    const response = await bff<Prices>(`/api/rwa/tokens/prices?mints=${mints.join(',')}`);
    expect(response.status).toBe(200);
    expect(Object.keys(response.body.data.token_prices)).toHaveLength(35);
    expect(response.body.data.token_prices[XSTOCK_MINT]).toBe(catalog.prices.xstock);

    const calls = (await mock.requests({ since, upstream: 'coingecko' })).filter((c) =>
      c.path.startsWith('/onchain/simple/networks/solana/token_price/'),
    );
    expect(calls).toHaveLength(2);
  });

  it('accepts 100 mints and rejects 101', async () => {
    const hundred = Array.from({ length: 100 }, freshAddress);
    expect((await bff(`/api/rwa/tokens/prices?mints=${hundred.join(',')}`)).status).toBe(200);
    const tooMany = [...hundred, freshAddress()];
    expectApiError(
      await bff(`/api/rwa/tokens/prices?mints=${tooMany.join(',')}`),
      400,
      'BAD_REQUEST',
    );
  });

  it.each([
    ['missing mints', ''],
    ['empty mints', '?mints='],
    ['an invalid mint', `?mints=${XSTOCK_MINT},nope`],
  ])('rejects %s with 400', async (_label, query) => {
    expectApiError(await bff(`/api/rwa/tokens/prices${query}`), 400, 'BAD_REQUEST');
  });
});

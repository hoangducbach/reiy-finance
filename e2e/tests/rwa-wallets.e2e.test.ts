import { describe, expect, it } from 'vitest';
import { bff, expectApiError, freshAddress, mock } from '../support/client';
import { ATTRIBUTION, EMPTY_WALLET, XSTOCK_MINT } from '../support/fixtures';
import type { DataBody } from '../support/types';

interface Balances {
  attributes: {
    wallet_address: string;
    balances: { address: string; balance: string | null; balance_raw: string | null }[];
  };
}

interface Pnl {
  attributes: { wallet_address: string; token_stats: { address: string }[] };
}

describe.each(['balances', 'pnl'] as const)('GET /api/rwa/wallets/{address}/%s', (kind) => {
  it('returns the wallet data with attribution, queried with networks=solana', async () => {
    const wallet = freshAddress();
    const since = await mock.mark();
    const response = await bff<DataBody<Balances | Pnl>>(`/api/rwa/wallets/${wallet}/${kind}`);

    expect(response.status).toBe(200);
    expect(response.body.attribution).toBe(ATTRIBUTION);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
    expect(response.body.data.attributes.wallet_address).toBe(wallet);

    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: `/onchain/wallets/${wallet}/${kind}`,
      query: { networks: 'solana' },
    });
  });

  it('caches per wallet: a second read does not call upstream', async () => {
    const wallet = freshAddress();
    const since = await mock.mark();
    expect((await bff(`/api/rwa/wallets/${wallet}/${kind}`)).status).toBe(200);
    expect((await bff(`/api/rwa/wallets/${wallet}/${kind}`)).status).toBe(200);
    expect(await mock.requests({ since, upstream: 'coingecko' })).toHaveLength(1);
  });

  it('cannot be switched to another network by the client', async () => {
    const wallet = freshAddress();
    const since = await mock.mark();
    const response = await bff(`/api/rwa/wallets/${wallet}/${kind}?networks=eth&network=eth`);
    expect(response.status).toBe(200);
    const [call] = await mock.requests({ since, upstream: 'coingecko' });
    expect(call?.query.networks).toBe('solana');
  });

  it('rejects an invalid address with 400 before calling upstream', async () => {
    const since = await mock.mark();
    expectApiError(await bff(`/api/rwa/wallets/0xdeadbeef/${kind}`), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since })).toEqual([]);
  });
});

describe('wallet balances content', () => {
  it('passes through null balances of new tokens', async () => {
    const response = await bff<DataBody<Balances>>(`/api/rwa/wallets/${freshAddress()}/balances`);
    const balances = response.body.data.attributes.balances;
    expect(balances.find((b) => b.address === XSTOCK_MINT)?.balance).toBe('12.5');
    expect(balances.some((b) => b.balance === null)).toBe(true);
  });

  it('returns an empty list for an empty wallet', async () => {
    const response = await bff<DataBody<Balances>>(`/api/rwa/wallets/${EMPTY_WALLET}/balances`);
    expect(response.status).toBe(200);
    expect(response.body.data.attributes.balances).toEqual([]);
  });
});

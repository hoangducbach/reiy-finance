import type { WalletBalancesResponse, WalletPnlResponse } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { WALLET, fakeCoinGecko, get, readJson } from './testing';
import { handleWalletBalances, handleWalletPnl } from './wallets';

const BALANCES: WalletBalancesResponse = {
  data: {
    id: WALLET,
    type: 'wallet_balances',
    attributes: {
      wallet_address: WALLET,
      total_holdings: 0,
      total_value_usd: '0',
      networks: [],
      balances: [],
    },
  },
};

const PNL: WalletPnlResponse = {
  data: {
    id: WALLET,
    type: 'wallet_pnl',
    attributes: {
      wallet_address: WALLET,
      total_tokens: 0,
      total_realized_pnl_usd: '0',
      total_unrealized_pnl_usd: '0',
      networks: [],
      token_stats: [],
    },
  },
};

function setup() {
  const coingecko = fakeCoinGecko();
  coingecko.walletBalances.mockResolvedValue(BALANCES);
  coingecko.walletPnl.mockResolvedValue(PNL);
  const deps = { coingecko };
  return {
    coingecko,
    balances: withErrorHandling((request: Request, params: { address: string }) =>
      handleWalletBalances(request, params, deps),
    ),
    pnl: withErrorHandling((request: Request, params: { address: string }) =>
      handleWalletPnl(request, params, deps),
    ),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe.each([
  ['balances', 'walletBalances', BALANCES] as const,
  ['pnl', 'walletPnl', PNL] as const,
])('wallet %s', (route, method, upstream) => {
  it('returns the wallet data with attribution and no-store', async () => {
    const handlers = setup();
    const response = await handlers[route](get(`/api/rwa/wallets/${WALLET}/${route}`), {
      address: WALLET,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await readJson(response)).toEqual({
      data: upstream.data,
      attribution: 'Powered by CoinGecko API',
    });
  });

  it('passes only the address, never a network, even when the client asks for one', async () => {
    const handlers = setup();
    await handlers[route](
      get(`/api/rwa/wallets/${WALLET}/${route}?networks=ethereum&network=eth`),
      { address: WALLET },
    );

    const calls = handlers.coingecko[method].mock.calls as unknown[][];
    expect(calls).toEqual([[WALLET]]);
  });

  it.each(['', '0x52908400098527886E0F7030069857D2E4169EE7', 'not a wallet', 'O'.repeat(44)])(
    'rejects address %j with 400',
    async (address) => {
      const handlers = setup();
      const response = await handlers[route](get(`/api/rwa/wallets/x/${route}`), { address });

      expect(response.status).toBe(400);
      expect((await readJson(response)).error?.details?.[0]?.path).toBe('address');
      expect(handlers.coingecko[method]).not.toHaveBeenCalled();
    },
  );

  it('maps an upstream failure to 502 without attribution', async () => {
    const handlers = setup();
    handlers.coingecko[method].mockRejectedValue(new UpstreamError('coingecko', 503, 'down'));
    const response = await handlers[route](get(`/api/rwa/wallets/${WALLET}/${route}`), {
      address: WALLET,
    });

    expect(response.status).toBe(502);
    expect((await readJson(response)).attribution).toBeUndefined();
  });
});

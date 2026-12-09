import type { CoinGeckoClient } from '@reiy/coingecko';
import { vi } from 'vitest';

/** Test-only helpers shared by the handler tests. */

export const MINT = 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
export const MINT_2 = 'EPjFWdd5AufqSSqeM2qJdxzPLHzpPdT5hNVXgHUXwBF5';
export const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

type Fn = (...args: never[]) => unknown;
type FakeOf<T> = { [K in keyof T]: T[K] extends Fn ? ReturnType<typeof vi.fn<T[K]>> : T[K] };

export type FakeCoinGecko = FakeOf<CoinGeckoClient>;

/** A CoinGecko client whose methods all reject until a test stubs them. */
export function fakeCoinGecko(): FakeCoinGecko {
  const notStubbed = (name: string) =>
    vi.fn(() => Promise.reject(new Error(`coingecko.${name} not stubbed`)));
  return {
    rwaList: notStubbed('rwaList'),
    rwaMarkets: notStubbed('rwaMarkets'),
    rwaDetail: notStubbed('rwaDetail'),
    rwaTickers: notStubbed('rwaTickers'),
    rwaMarketChart: notStubbed('rwaMarketChart'),
    rwaIssuersList: notStubbed('rwaIssuersList'),
    rwaIssuer: notStubbed('rwaIssuer'),
    onchainTokenPrices: notStubbed('onchainTokenPrices'),
    onchainTokenInfo: notStubbed('onchainTokenInfo'),
    onchainTopHolders: notStubbed('onchainTopHolders'),
    walletBalances: notStubbed('walletBalances'),
    walletPnl: notStubbed('walletPnl'),
  } as unknown as FakeCoinGecko;
}

export function get(path: string): Request {
  return new Request(`http://localhost${path}`);
}

export interface JsonBody {
  data?: unknown;
  attribution?: string;
  error?: { code: string; message: string; details?: { path: string; message: string }[] };
}

export async function readJson(response: Response): Promise<JsonBody> {
  return (await response.json()) as JsonBody;
}

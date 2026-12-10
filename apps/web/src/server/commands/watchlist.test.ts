import type { RwaDetail, RwaMarketItem, RwaMarketsParams } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { WATCHLIST_SCAN_LIMIT, WATCHLIST_SIZE, loadWatchlist, toWatchlistAsset } from './watchlist';

const mint = (n: number) => new PublicKey(new Uint8Array(32).fill(n + 1)).toBase58();

function market(id: string, assetType: 'stock' | 'etf', marketCap: number | null): RwaMarketItem {
  return {
    id,
    asset_type: assetType,
    image: '',
    name: id,
    symbol: id.slice(0, 4),
    tokenized_market_data: { market_cap: marketCap },
  };
}

function detail(id: string, solanaMints: string[]): RwaDetail {
  return {
    id,
    asset_type: 'stock',
    image: {},
    last_updated: '',
    name: `Name ${id}`,
    symbol: id.slice(0, 4).toLowerCase(),
    web_slug: id,
    tokens: [
      ...solanaMints.map((solanaMint, i) => ({
        symbol: `${id.toUpperCase()}${i}`,
        issuer_details: { id: i === 0 ? 'xstocks-ecosystem' : 'ondo-tokenized-assets' },
        platforms: { solana: solanaMint },
      })),
      { symbol: 'ETHONLY', platforms: { ethereum: '0xabc' } },
    ],
  };
}

function fakeCoinGecko(
  stocks: RwaMarketItem[],
  etfs: RwaMarketItem[],
  details: Record<string, RwaDetail | Error>,
) {
  const rwaMarkets = vi.fn(async (params?: RwaMarketsParams) =>
    params?.asset_type === 'etf' ? etfs : stocks,
  );
  const rwaDetail = vi.fn(async (id: string) => {
    const value = details[id];
    if (value === undefined || value instanceof Error) {
      throw value ?? new UpstreamError('coingecko', 404, 'not found');
    }
    return value;
  });
  return { rwaMarkets, rwaDetail };
}

describe('toWatchlistAsset', () => {
  it('keeps only Solana tokens, with issuer ids and an uppercase ticker', () => {
    expect(toWatchlistAsset(detail('nvda', [mint(1), mint(2)]))).toEqual({
      assetId: 'nvda',
      assetName: 'Name nvda',
      ticker: 'NVDA',
      assetImage: null,
      tokens: [
        { mint: mint(1), symbol: 'NVDA0', issuerId: 'xstocks-ecosystem' },
        { mint: mint(2), symbol: 'NVDA1', issuerId: 'ondo-tokenized-assets' },
      ],
    });
  });

  it('shows token symbols the same way on every surface: NVDAx, NVDAon, NBIS', () => {
    const lowercase: RwaDetail = {
      ...detail('nvda', []),
      tokens: [
        {
          symbol: 'nvdax',
          issuer_details: { id: 'xstocks-ecosystem' },
          platforms: { solana: mint(1) },
        },
        {
          symbol: 'nvdaon',
          issuer_details: { id: 'ondo-tokenized-assets' },
          platforms: { solana: mint(2) },
        },
        { symbol: 'nbis', issuer_details: { id: 'backpack' }, platforms: { solana: mint(3) } },
        { name: 'Unnamed Stock', platforms: { solana: mint(4) } },
      ],
    };
    expect(toWatchlistAsset(lowercase)?.tokens).toEqual([
      { mint: mint(1), symbol: 'NVDAx', issuerId: 'xstocks-ecosystem' },
      { mint: mint(2), symbol: 'NVDAon', issuerId: 'ondo-tokenized-assets' },
      { mint: mint(3), symbol: 'NBIS', issuerId: 'backpack' },
      // A token without a symbol keeps its name as it is.
      { mint: mint(4), symbol: 'Unnamed Stock', issuerId: null },
    ]);
  });

  it('takes the logo from the detail image set, else the markets image, https only', () => {
    const logo = (size: string) => `https://coin-images.coingecko.com/coins/images/1/${size}/a.png`;
    const withImage = (image: RwaDetail['image']) => ({ ...detail('nvda', [mint(1)]), image });
    expect(
      toWatchlistAsset(withImage({ large: logo('large'), small: logo('small') }))?.assetImage,
    ).toBe(logo('small'));
    expect(toWatchlistAsset(withImage({}), logo('large'))?.assetImage).toBe(logo('large'));
    expect(toWatchlistAsset(withImage({ small: 'http://x.test/a.png' }))?.assetImage).toBeNull();
    expect(toWatchlistAsset(withImage({}), 'missing_large.png')?.assetImage).toBeNull();
  });

  it('returns null without a Solana token and drops duplicate mints', () => {
    expect(toWatchlistAsset(detail('none', []))).toBeNull();
    expect(toWatchlistAsset(detail('dup', [mint(3), mint(3)]))?.tokens).toHaveLength(1);
  });
});

describe('loadWatchlist', () => {
  it('ranks stocks and ETFs by market cap and keeps assets with a Solana token', async () => {
    const coingecko = fakeCoinGecko(
      [market('small', 'stock', 10), market('big', 'stock', 1000), market('nosol', 'stock', 500)],
      [market('fund', 'etf', 800), market('nocap', 'etf', null)],
      {
        small: detail('small', [mint(1)]),
        big: detail('big', [mint(2)]),
        nosol: detail('nosol', []),
        fund: detail('fund', [mint(3)]),
        nocap: detail('nocap', [mint(4)]),
      },
    );
    const watchlist = await loadWatchlist(coingecko);
    expect(watchlist.map((asset) => asset.assetId)).toEqual(['big', 'fund', 'small', 'nocap']);
    expect(coingecko.rwaMarkets).toHaveBeenCalledWith({
      asset_type: 'stock',
      order: 'market_cap_desc',
      per_page: 100,
    });
    expect(coingecko.rwaMarkets).toHaveBeenCalledWith({
      asset_type: 'etf',
      order: 'market_cap_desc',
      per_page: 100,
    });
  });

  it('falls back to the markets row image for each asset', async () => {
    const image = 'https://coin-images.coingecko.com/coins/images/7/large/big.png';
    const coingecko = fakeCoinGecko([{ ...market('big', 'stock', 1000), image }], [], {
      big: detail('big', [mint(2)]),
    });
    const [asset] = await loadWatchlist(coingecko);
    expect(asset?.assetImage).toBe(image);
  });

  it(`stops at ${WATCHLIST_SIZE} assets and never scans more than ${WATCHLIST_SCAN_LIMIT}`, async () => {
    const stocks = Array.from({ length: 100 }, (_, i) => market(`a${i}`, 'stock', 1000 - i));
    const details: Record<string, RwaDetail> = {};
    stocks.forEach((item, i) => {
      // Only every fourth asset has a Solana token.
      details[item.id] = detail(item.id, i % 4 === 0 ? [mint(i)] : []);
    });
    const coingecko = fakeCoinGecko(stocks, [], details);
    const watchlist = await loadWatchlist(coingecko);
    expect(watchlist).toHaveLength(WATCHLIST_SCAN_LIMIT / 4);
    expect(coingecko.rwaDetail).toHaveBeenCalledTimes(WATCHLIST_SCAN_LIMIT);

    const all = Object.fromEntries(stocks.map((item, i) => [item.id, detail(item.id, [mint(i)])]));
    const full = fakeCoinGecko(stocks, [], all);
    expect(await loadWatchlist(full)).toHaveLength(WATCHLIST_SIZE);
    // Batches of 10: two batches fill the list, no third batch.
    expect(full.rwaDetail).toHaveBeenCalledTimes(WATCHLIST_SIZE);
  });

  it('skips an asset whose detail fails and logs it', async () => {
    const log = vi.fn();
    const coingecko = fakeCoinGecko([market('ok', 'stock', 2), market('broken', 'stock', 3)], [], {
      ok: detail('ok', [mint(1)]),
      broken: new UpstreamError('coingecko', 500, 'boom'),
    });
    expect((await loadWatchlist(coingecko, log)).map((a) => a.assetId)).toEqual(['ok']);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('broken'));
  });

  it('fails when the markets call fails', async () => {
    const coingecko = fakeCoinGecko([], [], {});
    coingecko.rwaMarkets.mockRejectedValueOnce(new UpstreamError('coingecko', 500, 'down'));
    await expect(loadWatchlist(coingecko)).rejects.toBeInstanceOf(UpstreamError);
  });
});

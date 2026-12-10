import { UpstreamError } from '@reiy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleIssuer, handleIssuers } from './issuers';
import { fakeCoinGecko, get, readJson } from './testing';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function setup() {
  const coingecko = fakeCoinGecko();
  const call = withErrorHandling((request: Request) => handleIssuers(request, { coingecko }));
  return { coingecko, call };
}

describe('handleIssuers', () => {
  it('returns the issuer list with a 900 s shared cache and no attribution', async () => {
    const { coingecko, call } = setup();
    const issuers = [{ id: 'xstocks', name: 'xStocks' }];
    coingecko.rwaIssuersList.mockResolvedValue(issuers);
    const response = await call(get('/api/rwa/issuers'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=900, stale-while-revalidate=900',
    );
    expect(await readJson(response)).toEqual({ data: issuers });
  });

  it('maps an upstream failure to 502', async () => {
    const { coingecko, call } = setup();
    coingecko.rwaIssuersList.mockRejectedValue(new UpstreamError('coingecko', null, 'timeout'));
    const response = await call(get('/api/rwa/issuers'));

    expect(response.status).toBe(502);
    expect((await readJson(response)).error?.code).toBe('UPSTREAM_ERROR');
  });
});

describe('handleIssuer', () => {
  const LOGO = 'https://coin-images.coingecko.com/categories/images/20712/small/xstock_400x400.jpg';

  function setupOne() {
    const coingecko = fakeCoinGecko();
    const call = withErrorHandling((request: Request, params: { id: string }) =>
      handleIssuer(request, params, { coingecko }),
    );
    return { coingecko, call };
  }

  const issuer = (image: unknown) =>
    ({
      id: 'xstocks-ecosystem',
      name: 'xStocks',
      market_cap: 1,
      market_cap_change_24h: 0,
      volume_24h: 1,
      updated_at: '2026-12-09T00:00:00Z',
      image,
      tokens: [{ id: 'nvidia-xstock', symbol: 'nvdax', name: 'NVIDIA xStock', platforms: {} }],
    }) as never;

  it('returns id, name and the small https logo with a 300 s shared cache', async () => {
    const { coingecko, call } = setupOne();
    coingecko.rwaIssuer.mockResolvedValue(
      issuer({ thumb: LOGO.replace('small', 'thumb'), small: LOGO, large: 'x' }),
    );
    const response = await call(get('/api/rwa/issuers/xstocks-ecosystem'), {
      id: 'xstocks-ecosystem',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=300',
    );
    // The token list is dropped: the browser only needs the badge.
    expect(await readJson(response)).toEqual({
      data: { id: 'xstocks-ecosystem', name: 'xStocks', image: LOGO },
    });
    expect(coingecko.rwaIssuer).toHaveBeenCalledWith('xstocks-ecosystem');
  });

  it('returns a null image when the issuer has none or it is not https', async () => {
    const { coingecko, call } = setupOne();
    coingecko.rwaIssuer.mockResolvedValueOnce(issuer(undefined));
    coingecko.rwaIssuer.mockResolvedValueOnce(issuer({ small: 'http://x.test/a.png' }));
    for (let i = 0; i < 2; i += 1) {
      const response = await call(get('/api/rwa/issuers/xstocks'), { id: 'xstocks' });
      expect((await readJson(response)).data).toMatchObject({ image: null });
    }
  });

  it('rejects an invalid id with 400 before any upstream call', async () => {
    const { coingecko, call } = setupOne();
    const response = await call(get('/api/rwa/issuers/NOT_A_SLUG'), { id: 'NOT A SLUG' });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.code).toBe('BAD_REQUEST');
    expect(coingecko.rwaIssuer).not.toHaveBeenCalled();
  });

  it('maps an upstream 404 to 404 NOT_FOUND', async () => {
    const { coingecko, call } = setupOne();
    coingecko.rwaIssuer.mockRejectedValue(new UpstreamError('coingecko', 404, 'not found'));
    const response = await call(get('/api/rwa/issuers/nope'), { id: 'nope' });

    expect(response.status).toBe(404);
    expect((await readJson(response)).error?.code).toBe('NOT_FOUND');
  });
});

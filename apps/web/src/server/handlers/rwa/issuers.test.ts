import { UpstreamError } from '@reiy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleIssuers } from './issuers';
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

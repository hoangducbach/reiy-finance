import { createActionHeaders } from '@solana/actions';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { middleware, config as middlewareConfig } from '@/middleware';
import { ACTIONS_HEADERS, ACTION_VERSION } from '@/server/handlers/actions/http';
import { EDGE_ACTIONS_HEADERS, GEO_BLOCKED_MESSAGE, decideGeofence } from './geofence';

describe('EDGE_ACTIONS_HEADERS', () => {
  it('equals createActionHeaders output used by the Actions routes', () => {
    expect(EDGE_ACTIONS_HEADERS).toEqual(
      createActionHeaders({ chainId: 'mainnet', actionVersion: ACTION_VERSION }),
    );
    expect(EDGE_ACTIONS_HEADERS).toEqual(ACTIONS_HEADERS);
  });
});

describe('decideGeofence', () => {
  it.each([
    ['GET', '/api/actions/rwa/nvidia', 'US'],
    ['POST', '/api/actions/rwa/nvidia', 'US'],
    ['POST', '/api/actions/rwa/nvidia', 'us'],
    ['GET', '/api/actions', 'US'],
  ])('blocks %s %s from %s with the Actions shape and headers', (method, pathname, country) => {
    const decision = decideGeofence({ method, pathname, country });
    expect(decision).toEqual({
      blocked: true,
      status: 451,
      headers: { ...EDGE_ACTIONS_HEADERS, 'cache-control': 'no-store' },
      body: { message: GEO_BLOCKED_MESSAGE },
    });
  });

  it.each([
    ['POST', '/api/swap/quote'],
    ['POST', '/api/swap/execute'],
    ['GET', '/api/swap'],
    ['POST', '/api/commands/prepare'],
  ])('blocks %s %s from the US with the BFF error body', (method, pathname) => {
    const decision = decideGeofence({ method, pathname, country: 'US' });
    expect(decision).toEqual({
      blocked: true,
      status: 451,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      body: { error: { code: 'GEO_BLOCKED', message: GEO_BLOCKED_MESSAGE } },
    });
  });

  it.each([
    ['other country', 'POST', '/api/swap/quote', 'DE'],
    ['other country on actions', 'GET', '/api/actions/rwa/nvidia', 'VN'],
    ['missing header', 'POST', '/api/swap/quote', null],
    ['empty header', 'POST', '/api/actions/rwa/nvidia', ''],
    ['non-matching path', 'GET', '/api/rwa/screener', 'US'],
    ['path that only shares a prefix', 'GET', '/api/swapper', 'US'],
    ['command stream (market data only)', 'GET', '/api/stream/commands', 'US'],
    ['other command paths', 'POST', '/api/commands/prepare/extra', 'US'],
    ['command prepare from another country', 'POST', '/api/commands/prepare', 'DE'],
    ['command prepare preflight from the US', 'OPTIONS', '/api/commands/prepare', 'US'],
    ['actions.json', 'GET', '/actions.json', 'US'],
    ['actions preflight from the US', 'OPTIONS', '/api/actions/rwa/nvidia', 'US'],
    ['swap preflight from the US', 'options', '/api/swap/quote', 'US'],
  ])('lets through: %s', (_label, method, pathname, country) => {
    expect(decideGeofence({ method, pathname, country })).toEqual({ blocked: false });
  });
});

describe('middleware', () => {
  function request(path: string, country: string | null, method = 'GET'): NextRequest {
    const headers = new Headers();
    if (country !== null) headers.set('x-vercel-ip-country', country);
    return new NextRequest(`https://reiy.test${path}`, { method, headers });
  }

  it('matches only the swap, actions and command prepare API paths', () => {
    expect(middlewareConfig.matcher).toEqual([
      '/api/swap/:path*',
      '/api/actions/:path*',
      '/api/commands/prepare',
    ]);
  });

  it('returns 451 with the Actions shape and CORS headers for US Actions requests', async () => {
    const response = middleware(request('/api/actions/rwa/nvidia?mint=x', 'US'));
    expect(response.status).toBe(451);
    for (const [name, value] of Object.entries(EDGE_ACTIONS_HEADERS)) {
      expect(response.headers.get(name), name).toBe(value);
    }
    expect(await response.json()).toEqual({ message: GEO_BLOCKED_MESSAGE });
  });

  it('returns 451 GEO_BLOCKED for US swap requests', async () => {
    const response = middleware(request('/api/swap/quote', 'US', 'POST'));
    expect(response.status).toBe(451);
    expect(await response.json()).toEqual({
      error: { code: 'GEO_BLOCKED', message: GEO_BLOCKED_MESSAGE },
    });
  });

  it('returns 451 GEO_BLOCKED for US command prepare requests', async () => {
    const response = middleware(request('/api/commands/prepare', 'us', 'POST'));
    expect(response.status).toBe(451);
    expect(await response.json()).toEqual({
      error: { code: 'GEO_BLOCKED', message: GEO_BLOCKED_MESSAGE },
    });
  });

  it('continues for other countries, missing headers and preflights', () => {
    for (const response of [
      middleware(request('/api/swap/quote', 'FR', 'POST')),
      middleware(request('/api/actions/rwa/nvidia', null)),
      middleware(request('/api/actions/rwa/nvidia', 'US', 'OPTIONS')),
      middleware(request('/api/commands/prepare', 'VN', 'POST')),
    ]) {
      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-next')).toBe('1');
    }
  });
});

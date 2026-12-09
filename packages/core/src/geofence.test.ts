import { describe, expect, it } from 'vitest';
import { GEO_BLOCKED_STATUS, isGeoBlockedRequest } from './geofence.js';

describe('GEO_BLOCKED_STATUS', () => {
  it('is HTTP 451', () => {
    expect(GEO_BLOCKED_STATUS).toBe(451);
  });
});

describe('isGeoBlockedRequest', () => {
  it.each([
    '/api/swap',
    '/api/swap/',
    '/api/swap/order',
    '/api/swap/execute',
    '/api/actions',
    '/api/actions/rwa/nvda',
  ])('blocks US requests to %s', (pathname) => {
    expect(isGeoBlockedRequest({ country: 'US', pathname })).toBe(true);
  });

  it('matches the country case-insensitively', () => {
    expect(isGeoBlockedRequest({ country: 'us', pathname: '/api/swap/order' })).toBe(true);
    expect(isGeoBlockedRequest({ country: 'Us', pathname: '/api/actions/x' })).toBe(true);
  });

  it.each(['/', '/api/assets', '/api/swapper', '/api/actionsx/y', '/swap', '/api'])(
    'does not block US requests to %s',
    (pathname) => {
      expect(isGeoBlockedRequest({ country: 'US', pathname })).toBe(false);
    },
  );

  it.each(['VN', 'DE', 'GB', 'USA'])('does not block requests from %s', (country) => {
    expect(isGeoBlockedRequest({ country, pathname: '/api/swap/order' })).toBe(false);
  });

  it.each([undefined, null, ''])('does not block when the country is %s', (country) => {
    expect(isGeoBlockedRequest({ country, pathname: '/api/swap/order' })).toBe(false);
  });
});

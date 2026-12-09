import { describe, expect, it } from 'vitest';
import { COINGECKO_ISSUER_IDS, ISSUER_ID_PATTERN, resolveIssuer } from './issuers.js';

describe('resolveIssuer', () => {
  it.each([
    ['xstocks-ecosystem', 'xstocks'],
    ['ondo-tokenized-assets', 'ondo'],
    ['tessera-tokenized-pre-ipo-assets', 'tessera'],
  ])('maps the CoinGecko issuer id %s to %s', (id, issuer) => {
    expect(resolveIssuer(id)).toBe(issuer);
  });

  it.each(['xstocks', 'ondo', 'tessera', 'oro'])('keeps the short name %s', (name) => {
    expect(resolveIssuer(name)).toBe(name);
  });

  it.each(['backpack-securities-ecosystem', 'securitize-ecosystem', 'acme'])(
    'maps any other CoinGecko issuer id (%s) to other',
    (id) => {
      expect(resolveIssuer(id)).toBe('other');
    },
  );

  it.each(['', 'Ondo', 'ondo tokens', '-ondo', 'ondo-', 'a'.repeat(65), 'ondo_tokenized'])(
    'rejects %j, which is not an issuer id',
    (input) => {
      expect(ISSUER_ID_PATTERN.test(input)).toBe(false);
      expect(() => resolveIssuer(input)).toThrow(RangeError);
    },
  );

  it('only maps ids that match the id pattern', () => {
    for (const id of Object.keys(COINGECKO_ISSUER_IDS)) {
      expect(ISSUER_ID_PATTERN.test(id)).toBe(true);
    }
  });
});

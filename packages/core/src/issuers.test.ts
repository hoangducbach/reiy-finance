import { describe, expect, it } from 'vitest';
import {
  COINGECKO_ISSUER_IDS,
  ISSUER_ID_PATTERN,
  resolveIssuer,
  displayTokenSymbol,
} from './issuers.js';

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

describe('displayTokenSymbol', () => {
  it.each([
    ['nvdax', 'xstocks-ecosystem', 'NVDAx'],
    ['mstrx', 'xstocks-ecosystem', 'MSTRx'],
    ['crclx', 'xstocks-ecosystem', 'CRCLx'],
    ['NVDAX', 'xstocks-ecosystem', 'NVDAx'],
    ['NVDAx', 'xstocks-ecosystem', 'NVDAx'],
    [' spyx ', 'xstocks', 'SPYx'],
    ['nvdaon', 'ondo-tokenized-assets', 'NVDAon'],
    ['SPYON', 'ondo', 'SPYon'],
    ['NVDAon', 'ondo-tokenized-assets', 'NVDAon'],
    ['nbis', 'backpack', 'NBIS'],
    ['nvda', null, 'NVDA'],
    ['nvdax', null, 'NVDAX'],
    ['nvdax', 'Not An Id', 'NVDAX'],
  ])('shows %j of issuer %j as %j', (symbol, issuerId, expected) => {
    expect(displayTokenSymbol(symbol, issuerId)).toBe(expected);
  });

  it('uppercases an issuer symbol without the issuer suffix', () => {
    expect(displayTokenSymbol('tsla', 'xstocks-ecosystem')).toBe('TSLA');
    expect(displayTokenSymbol('x', 'xstocks-ecosystem')).toBe('X');
    expect(displayTokenSymbol('on', 'ondo-tokenized-assets')).toBe('ON');
  });

  it('keeps a mixed-case symbol of another issuer as it is styled', () => {
    expect(displayTokenSymbol('DEMOx', 'reiy-demo')).toBe('DEMOx');
  });

  it('is idempotent', () => {
    for (const [symbol, issuer] of [
      ['nvdax', 'xstocks-ecosystem'],
      ['nvdaon', 'ondo-tokenized-assets'],
      ['nbis', null],
    ] as const) {
      const once = displayTokenSymbol(symbol, issuer);
      expect(displayTokenSymbol(once, issuer)).toBe(once);
    }
  });
});

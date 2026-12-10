import { describe, expect, it } from 'vitest';
import { httpsImageUrl, pickImageUrl } from './image-url.js';

describe('httpsImageUrl', () => {
  it('keeps absolute https URLs', () => {
    const url = 'https://coin-images.coingecko.com/coins/images/1/small/logo.png?1700000000';
    expect(httpsImageUrl(url)).toBe(url);
    expect(httpsImageUrl(`  ${url}  `)).toBe(url);
  });

  it.each([
    null,
    undefined,
    42,
    '',
    'missing_thumb.png',
    '/images/logo.png',
    'http://coin-images.coingecko.com/logo.png',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    'https://user:pass@coin-images.coingecko.com/logo.png',
    `https://coin-images.coingecko.com/${'a'.repeat(2048)}.png`,
  ])('refuses %j', (value) => {
    expect(httpsImageUrl(value)).toBeNull();
  });
});

describe('pickImageUrl', () => {
  const at = (size: string) => `https://coin-images.coingecko.com/coins/images/1/${size}/a.png`;

  it('prefers small, then thumb, then large', () => {
    expect(pickImageUrl({ large: at('large'), small: at('small'), thumb: at('thumb') })).toBe(
      at('small'),
    );
    expect(pickImageUrl({ large: at('large'), thumb: at('thumb') })).toBe(at('thumb'));
    expect(pickImageUrl({ large: at('large') })).toBe(at('large'));
  });

  it('skips candidates that are not https', () => {
    expect(pickImageUrl({ small: 'http://x.test/a.png', large: at('large') })).toBe(at('large'));
  });

  it('accepts the plain string of /rwas/markets', () => {
    expect(pickImageUrl(at('large'))).toBe(at('large'));
  });

  it('returns null without a usable image', () => {
    expect(pickImageUrl(undefined)).toBeNull();
    expect(pickImageUrl(null)).toBeNull();
    expect(pickImageUrl({})).toBeNull();
    expect(pickImageUrl('missing_large.png')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { corsImageUrl } from './cors-images';

const LOGO = 'https://coin-images.coingecko.com/coins/images/1/small/nvidia.png';

describe('corsImageUrl', () => {
  it('allows https logos on the CORS-safe CoinGecko image host', () => {
    expect(corsImageUrl(LOGO)).toBe(LOGO);
  });

  it.each([
    null,
    undefined,
    // No CORS headers: the texture upload would fail on a tainted image.
    'https://assets.coingecko.com/coins/images/1/small/nvidia.png',
    'https://mock-upstream.invalid/images/nvidia-small.png',
    'http://coin-images.coingecko.com/coins/images/1/small/nvidia.png',
    'not a url',
  ])('refuses %s', (url) => {
    expect(corsImageUrl(url)).toBeNull();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetLogo, initials } from './asset-logo';
import { stubImageLoading } from './test-images';

const LOGO = 'https://coin-images.coingecko.com/coins/images/1/small/nvidia.png';
const BADGE = 'https://coin-images.coingecko.com/categories/images/20712/small/xstock.jpg';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function logo(container: HTMLElement) {
  return container.querySelector('[data-slot="asset-logo"]') as HTMLElement;
}

describe('AssetLogo', () => {
  it('is decorative by default: hidden from assistive tech, with an empty alt', () => {
    stubImageLoading();
    const { container } = render(<AssetLogo src={LOGO} fallbackText="NVDA" size="lg" />);

    expect(logo(container).getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('img')).toBeNull();
    const img = container.querySelector('img[data-slot="avatar-image"]') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(LOGO);
    expect(img.getAttribute('alt')).toBe('');
    // Fixed size and lazy loading: no layout shift, no eager third-party requests.
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['56', '56']);
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('loads CORS-safe logos in CORS mode, like the coin texture, and others without', () => {
    stubImageLoading();
    const { container, rerender } = render(<AssetLogo src={LOGO} fallbackText="NVDA" />);
    const img = () => container.querySelector('img[data-slot="avatar-image"]');
    expect(img()?.getAttribute('crossorigin')).toBe('anonymous');

    // No CORS headers on this host: a CORS-mode request would fail.
    rerender(
      <AssetLogo
        src="https://assets.coingecko.com/coins/images/1/small/a.png"
        fallbackText="NVDA"
      />,
    );
    expect(img()?.hasAttribute('crossorigin')).toBe(false);
  });

  it('has one accessible name when given a label, whether the image loaded or not', () => {
    stubImageLoading();
    render(<AssetLogo src={LOGO} fallbackText="NVDA" label="NVIDIA" />);
    expect(screen.getByRole('img', { name: 'NVIDIA' })).toBeTruthy();
    cleanup();

    render(<AssetLogo src={null} fallbackText="NVDA" label="NVIDIA" />);
    expect(screen.getByRole('img', { name: 'NVIDIA' }).textContent).toBe('NV');
  });

  it.each([
    ['no logo', null],
    ['an http logo', 'http://coin-images.coingecko.com/a.png'],
    ['a relative path', '/missing_small.png'],
  ])('shows the ticker letters with %s', (_, src) => {
    stubImageLoading();
    const { container } = render(<AssetLogo src={src} fallbackText="SPYx" />);
    expect(container.querySelector('img')).toBeNull();
    expect(logo(container).textContent).toBe('SP');
  });

  it('shows the ticker letters when the logo fails to load', async () => {
    stubImageLoading({ fail: true });
    const { container } = render(<AssetLogo src={LOGO} fallbackText="NVDAx" />);
    expect(container.querySelector('img[data-slot="avatar-image"]')).toBeNull();
    // After a short delay, so a logo from the browser cache never flashes the letters first.
    expect(await screen.findByText('NV')).toBeTruthy();
  });

  it('adds the issuer badge and drops it when its image fails', () => {
    stubImageLoading();
    const { container } = render(<AssetLogo src={LOGO} fallbackText="NVDA" badgeSrc={BADGE} />);
    const badge = container.querySelector('[data-slot="asset-logo-badge"] img') as HTMLElement;
    expect(badge.getAttribute('src')).toBe(BADGE);
    expect(badge.getAttribute('alt')).toBe('');

    fireEvent.error(badge);
    expect(container.querySelector('[data-slot="asset-logo-badge"]')).toBeNull();
  });

  it('ignores a badge that is not https', () => {
    const { container } = render(
      <AssetLogo src={LOGO} fallbackText="NVDA" badgeSrc="javascript:alert(1)" />,
    );
    expect(container.querySelector('[data-slot="asset-logo-badge"]')).toBeNull();
  });
});

describe('initials', () => {
  it.each([
    ['NVDAx', 'NV'],
    ['S&P 500 ETF', 'SP'],
    ['x', 'X'],
    ['···', '?'],
  ])('%s → %s', (text, expected) => {
    expect(initials(text)).toBe(expected);
  });
});

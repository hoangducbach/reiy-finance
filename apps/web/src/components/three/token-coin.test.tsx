// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenCoinSceneProps } from './token-coin-scene';
import { stubBrowser } from './test-env';

const scene = vi.hoisted(() => ({ imported: vi.fn(), props: vi.fn() }));

vi.mock('./token-coin-scene', () => {
  scene.imported();
  return {
    default: function FakeCoin(props: TokenCoinSceneProps) {
      scene.props(props);
      return <div data-testid="coin-scene" />;
    },
  };
});
vi.mock('./webgl', () => ({ detectWebGL: () => true }));

import { stubImageLoading } from '../test-images';
import { TokenCoin } from './token-coin';

const LOGO = 'https://coin-images.coingecko.com/coins/images/1/small/nvidia.png';

beforeEach(() => {
  scene.imported.mockClear();
  scene.props.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TokenCoin', () => {
  it('renders a flat coin with the ticker and an accessible name before the 3D loads', () => {
    stubBrowser();
    render(<TokenCoin symbol="NVDAx" size="lg" />);

    const coin = screen.getByRole('img', { name: 'NVDAx token coin' });
    expect(coin.textContent).toBe('NVDAx');
    expect(coin.closest('[data-three-state]')!.className).toContain('size-40');
    expect(scene.imported).not.toHaveBeenCalled();
  });

  it('is decorative when not interactive', () => {
    stubBrowser();
    render(<TokenCoin symbol="TSLAx" interactive={false} />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('loads one shared scene chunk for several coins and passes the props through', async () => {
    const browser = stubBrowser();
    render(
      <>
        <TokenCoin symbol="NVDAx" spinOnMount aria-label="Nvidia shares" />
        <TokenCoin symbol="SPYx" size="sm" />
      </>,
    );
    act(() => browser.setInView(true));

    expect(await screen.findAllByTestId('coin-scene')).toHaveLength(2);
    expect(scene.imported).toHaveBeenCalledTimes(1);
    expect(scene.props).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: 'NVDAx',
        label: 'Nvidia shares',
        spinOnMount: true,
        interactive: true,
        animate: true,
      }),
    );
  });

  it('passes reduced motion to the scene', async () => {
    const browser = stubBrowser({ reducedMotion: true });
    render(<TokenCoin symbol="NVDAx" spinOnMount />);
    act(() => browser.setInView(true));

    await screen.findByTestId('coin-scene');
    expect(scene.props).toHaveBeenLastCalledWith(expect.objectContaining({ animate: false }));
  });
});

describe('TokenCoin logo', () => {
  it('passes a CORS-safe logo to the scene as its texture', async () => {
    const browser = stubBrowser();
    render(<TokenCoin symbol="NVDAx" imageUrl={LOGO} />);
    act(() => browser.setInView(true));

    await screen.findByTestId('coin-scene');
    expect(scene.props).toHaveBeenLastCalledWith(expect.objectContaining({ textureUrl: LOGO }));
  });

  it('keeps the ticker-only faces for a logo on a host without CORS', async () => {
    const browser = stubBrowser();
    render(
      <TokenCoin symbol="NVDAx" imageUrl="https://assets.coingecko.com/coins/images/1/a.png" />,
    );
    act(() => browser.setInView(true));

    await screen.findByTestId('coin-scene');
    expect(scene.props).toHaveBeenLastCalledWith(expect.objectContaining({ textureUrl: null }));
  });

  it("shows the logo above the ticker in the flat coin, under the coin's one name", () => {
    stubBrowser();
    stubImageLoading();
    render(<TokenCoin symbol="NVDAx" imageUrl={LOGO} />);

    const coin = screen.getByRole('img', { name: 'NVDAx token coin' });
    expect(coin.querySelector('img')?.getAttribute('src')).toBe(LOGO);
    expect(coin.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(coin.textContent).toBe('NVDAx');
  });
});

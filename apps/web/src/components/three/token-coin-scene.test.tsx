// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Load = (url: string, onLoad: (t: unknown) => void, p: unknown, onError: () => void) => void;

const fakes = vi.hoisted(() => ({
  invalidate: vi.fn(),
  crossOrigin: vi.fn(),
  load: vi.fn<Load>(),
}));

vi.mock('@react-three/fiber', () => ({
  useThree: (select: (state: { invalidate: () => void }) => unknown) =>
    select({ invalidate: fakes.invalidate }),
}));

// The hook needs only these from three; mocking the rest keeps three's build out of jsdom.
vi.mock('three', () => ({
  SRGBColorSpace: 'srgb',
  TextureLoader: class {
    setCrossOrigin(value: string) {
      fakes.crossOrigin(value);
      return this;
    }
    load(...args: Parameters<Load>) {
      fakes.load(...args);
    }
  },
}));

vi.mock('./chrome-canvas', () => ({ ChromeCanvas: () => null, CHROME_MATERIAL: {} }));
vi.mock('./fitted-text', () => ({ FittedText: () => null }));

import { useLogoTexture } from './token-coin-scene';

const LOGO = 'https://coin-images.coingecko.com/coins/images/1/small/nvidia.png';

function fakeTexture() {
  return { colorSpace: '', anisotropy: 1, dispose: vi.fn() };
}

beforeEach(() => {
  fakes.invalidate.mockClear();
  fakes.crossOrigin.mockClear();
  fakes.load.mockReset();
});

afterEach(cleanup);

describe('useLogoTexture', () => {
  it('loads nothing without a URL', () => {
    const { result } = renderHook(() => useLogoTexture(null));
    expect(result.current).toBeNull();
    expect(fakes.load).not.toHaveBeenCalled();
  });

  it('loads the logo anonymously, in sRGB, and redraws the on-demand canvas', () => {
    const texture = fakeTexture();
    fakes.load.mockImplementation((_url, onLoad) => onLoad(texture));
    const { result, unmount } = renderHook(() => useLogoTexture(LOGO));

    expect(fakes.crossOrigin).toHaveBeenCalledWith('anonymous');
    expect(fakes.load.mock.calls[0]?.[0]).toBe(LOGO);
    expect(result.current).toBe(texture);
    expect(texture.colorSpace).toBe('srgb');
    expect(fakes.invalidate).toHaveBeenCalled();

    unmount();
    expect(texture.dispose).toHaveBeenCalled();
  });

  it('stays null when the image fails (CORS, network), so the face shows the ticker', () => {
    let fail = () => {};
    fakes.load.mockImplementation((_url, _onLoad, _progress, onError) => {
      fail = onError;
    });
    const { result } = renderHook(() => useLogoTexture(LOGO));
    act(() => fail());
    expect(result.current).toBeNull();
  });

  it('disposes a texture that arrives after the coin is gone', () => {
    let finish: (t: unknown) => void = () => {};
    fakes.load.mockImplementation((_url, onLoad) => {
      finish = onLoad;
    });
    const { unmount } = renderHook(() => useLogoTexture(LOGO));
    unmount();
    const late = fakeTexture();
    finish(late);
    expect(late.dispose).toHaveBeenCalled();
  });
});

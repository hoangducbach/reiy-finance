// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThreeSceneProps } from './three-stage';
import { stubBrowser } from './test-env';

const scene = vi.hoisted(() => ({ imported: vi.fn(), props: vi.fn(), fail: false }));
const webgl = vi.hoisted(() => ({ supported: true }));

// Stands in for the real scene (three cannot render in jsdom) and records when it is imported.
vi.mock('./hero-wordmark-scene', () => {
  scene.imported();
  return {
    default: function FakeScene(props: ThreeSceneProps) {
      if (scene.fail) throw new Error('context lost');
      scene.props(props);
      return (
        <button type="button" data-testid="scene" onClick={props.onReady}>
          3D
        </button>
      );
    },
  };
});
vi.mock('./webgl', () => ({ detectWebGL: () => webgl.supported }));

import { HeroWordmark } from './hero-wordmark';

beforeEach(() => {
  webgl.supported = true;
  scene.fail = false;
  scene.imported.mockClear();
  scene.props.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stage(container: HTMLElement) {
  return container.querySelector('[data-three-state]')!;
}

describe('HeroWordmark', () => {
  it('renders the 2D chrome fallback and does not import the 3D scene before it is visible', async () => {
    stubBrowser();
    const { container } = render(<HeroWordmark className="h-64" />);

    expect(screen.getByText('REIY')).toBeTruthy();
    expect(stage(container).getAttribute('data-three-state')).toBe('fallback');
    expect(stage(container).className).toContain('h-64');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(scene.imported).not.toHaveBeenCalled();
  });

  it('imports the scene once in view, then fades the fallback out when the first frame is ready', async () => {
    const browser = stubBrowser();
    const { container } = render(<HeroWordmark />);
    act(() => browser.setInView(true));

    const button = await screen.findByTestId('scene');
    expect(scene.imported).toHaveBeenCalledTimes(1);
    expect(scene.props).toHaveBeenLastCalledWith(
      expect.objectContaining({ animate: true, active: true }),
    );
    expect(stage(container).getAttribute('data-three-state')).toBe('loading');

    act(() => button.click());
    expect(stage(container).getAttribute('data-three-state')).toBe('ready');
    const fallback = screen.getByText('REIY').closest('[aria-hidden]')!.parentElement!;
    expect(fallback.className).toContain('opacity-0');
  });

  it('keeps the fallback without WebGL', async () => {
    webgl.supported = false;
    const browser = stubBrowser();
    const { container } = render(<HeroWordmark />);
    act(() => browser.setInView(true));

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(scene.imported).not.toHaveBeenCalled();
    expect(stage(container).getAttribute('data-three-state')).toBe('fallback');
  });

  it('turns motion off under prefers-reduced-motion', async () => {
    const browser = stubBrowser({ reducedMotion: true });
    render(<HeroWordmark />);
    act(() => browser.setInView(true));

    await screen.findByTestId('scene');
    expect(scene.props).toHaveBeenLastCalledWith(expect.objectContaining({ animate: false }));
  });

  it('pauses rendering when scrolled out of view', async () => {
    const browser = stubBrowser();
    render(<HeroWordmark />);
    act(() => browser.setInView(true));
    await screen.findByTestId('scene');

    act(() => browser.setInView(false));
    expect(scene.props).toHaveBeenLastCalledWith(expect.objectContaining({ active: false }));
  });

  it('goes back to the fallback for good when the scene throws', async () => {
    scene.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const browser = stubBrowser();
    const { container } = render(<HeroWordmark />);
    act(() => browser.setInView(true));

    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(stage(container).getAttribute('data-three-state')).toBe('fallback');
    expect(screen.getByText('REIY')).toBeTruthy();
  });
});

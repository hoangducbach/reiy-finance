// @vitest-environment jsdom
import type { TokenSafetyReport } from '@reiy/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlobeSceneProps } from '@/components/three/globe-scene';
import { stubLiquidGlass } from '@/components/test-glass';
import { stubBrowser } from '@/components/three/test-env';
import { makeCommand } from '@/features/commands/testing';
import { GlobeView, type GlobeViewProps } from './globe-view';

const fakes = vi.hoisted(() => ({
  webgl: true,
  imported: vi.fn(),
  props: vi.fn<(props: GlobeSceneProps) => void>(),
}));

vi.mock('@/components/three/globe-scene', () => {
  fakes.imported();
  return {
    default: function FakeGlobe(props: GlobeSceneProps) {
      fakes.props(props);
      return <div data-testid="globe-scene" />;
    },
  };
});
vi.mock('@/components/three/webgl', () => ({ detectWebGL: () => fakes.webgl }));

const NVDA_MINT = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

class FakeEventSource extends EventTarget {
  static instances: FakeEventSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }
  close(): void {
    this.readyState = 2;
  }
}

function dotsFile() {
  const buffer = Buffer.alloc(8);
  buffer.writeInt16LE(374, 0);
  buffer.writeInt16LE(-1221, 2);
  buffer.writeInt16LE(475, 4);
  buffer.writeInt16LE(85, 6);
  return { version: 1, scale: 10, count: 2, points: buffer.toString('base64') };
}

function safety(overrides: Partial<TokenSafetyReport> = {}): TokenSafetyReport {
  return {
    mint: NVDA_MINT,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: null,
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
}

let screenerStatus = 200;
let safetyReport = safety();

function stubFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url === '/data/globe-dots.json') return json(200, dotsFile());
    if (url.startsWith('/api/rwa/screener')) {
      return screenerStatus === 200
        ? json(200, {
            data: [
              {
                id: 'nvidia',
                name: 'NVIDIA',
                symbol: 'nvda',
                tokenized_market_data: { current_price: 181.42, price_change_percentage_24h: 1.2 },
              },
              {
                id: 'amazon',
                name: 'Amazon',
                symbol: 'amzn',
                tokenized_market_data: { current_price: 230.1, price_change_percentage_24h: -0.6 },
              },
            ],
          })
        : json(502, { error: { code: 'UPSTREAM_ERROR', message: 'Upstream failed' } });
    }
    if (url === '/api/rwa/assets/nvidia') {
      return json(200, {
        data: {
          id: 'nvidia',
          name: 'NVIDIA',
          symbol: 'nvda',
          solanaTokens: [
            { symbol: 'NVDAx', solanaMint: NVDA_MINT },
            { symbol: 'NVDAon', solanaMint: 'gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo' },
          ],
        },
      });
    }
    if (url.startsWith('/api/rwa/tokens/') && url.endsWith('/safety')) {
      return json(200, { data: safetyReport });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: url } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderGlobe(props: Partial<GlobeViewProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GlobeView commands={[]} {...props} />
    </QueryClientProvider>,
  );
}

function lastSceneProps(): GlobeSceneProps {
  const call = fakes.props.mock.calls.at(-1);
  if (!call) throw new Error('the scene never rendered');
  return call[0];
}

function row(name: string) {
  return screen.getByRole('button', { name: new RegExp(`^${name}`) });
}

beforeEach(() => {
  fakes.webgl = true;
  fakes.imported.mockClear();
  fakes.props.mockClear();
  FakeEventSource.instances = [];
  screenerStatus = 200;
  safetyReport = safety();
  vi.stubGlobal('EventSource', FakeEventSource);
  stubLiquidGlass();
  stubFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GlobeView without WebGL', () => {
  it('shows the list and the flat map, and never loads the 3D scene', async () => {
    fakes.webgl = false;
    const browser = stubBrowser();
    renderGlobe();
    act(() => browser.setInView(true));

    const table = screen.getByRole('table');
    expect(within(table).getByRole('button', { name: /^NVIDIA/ })).toBeTruthy();
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(20);
    expect(await within(table).findByText('$181.42')).toBeTruthy();
    expect(screen.getByTestId('globe-flat-map')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fakes.imported).not.toHaveBeenCalled();
    expect(screen.getByTestId('globe-flat-map').closest('[data-three-state]')).toHaveProperty(
      'dataset.threeState',
      'fallback',
    );
  });

  it('keeps names when prices fail', async () => {
    fakes.webgl = false;
    screenerStatus = 502;
    stubBrowser();
    renderGlobe();
    expect(await screen.findByText('Prices are unavailable right now.')).toBeTruthy();
    expect(row('NVIDIA')).toBeTruthy();
  });
});

describe('GlobeView with WebGL', () => {
  async function renderWithScene(props: Partial<GlobeViewProps> = {}, reducedMotion = false) {
    const browser = stubBrowser({ reducedMotion });
    const view = renderGlobe(props);
    act(() => browser.setInView(true));
    await screen.findByTestId('globe-scene');
    return view;
  }

  it('hands the scene the pins, west to east, with live commands brighter', async () => {
    const command = makeCommand({ assetId: 'nvidia' });
    await renderWithScene({ commands: [command] });
    const { pins, animate } = lastSceneProps();
    expect(animate).toBe(true);
    expect(pins[0]?.id).toBe('amazon');
    expect(pins.find((pin) => pin.id === 'nvidia')?.tone).toBe('hot');
    expect(pins.find((pin) => pin.id === 'apple')?.tone).toBe('base');
  });

  it('passes reduced motion to the scene', async () => {
    await renderWithScene({}, true);
    expect(lastSceneProps().animate).toBe(false);
  });

  it('selecting a row highlights its pin, turns the globe to it and opens the HUD', async () => {
    const user = userEvent.setup();
    await renderWithScene();
    await screen.findByText('$181.42');

    await user.click(row('NVIDIA'));

    expect(row('NVIDIA').getAttribute('aria-pressed')).toBe('true');
    expect(lastSceneProps()).toMatchObject({ activeId: 'nvidia', focus: { id: 'nvidia' } });
    const hud = screen.getByTestId('globe-hud');
    expect(within(hud).getByRole('heading', { name: 'NVIDIA' })).toBeTruthy();
    expect(within(hud).getByText('$181.42')).toBeTruthy();
    expect(within(hud).getByText('Santa Clara, US')).toBeTruthy();
  });

  it('a pick on the globe selects the row; an empty pick clears it', async () => {
    await renderWithScene();
    act(() => lastSceneProps().onPick('tesla'));
    expect(row('Tesla').getAttribute('aria-pressed')).toBe('true');
    act(() => lastSceneProps().onPick(null));
    expect(row('Tesla').getAttribute('aria-pressed')).toBe('false');
    // The card fades out, then leaves the DOM.
    await waitFor(() => expect(screen.queryByTestId('globe-hud')).toBeNull());
  });

  it('arrow keys cycle the pins while the globe has focus; Escape closes', async () => {
    const user = userEvent.setup();
    await renderWithScene();
    const globe = screen.getByRole('group', { name: 'Stocks pinned at their headquarters' });
    expect(globe.getAttribute('aria-roledescription')).toBe('3D globe');

    globe.focus();
    await user.keyboard('{ArrowRight}');
    expect(lastSceneProps().focus?.id).toBe('amazon');
    await user.keyboard('{ArrowRight}');
    expect(lastSceneProps().focus?.id).toBe('meta-platforms');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(lastSceneProps().focus?.id).toBe('taiwan-semiconductor-manufacturing');
    expect(screen.getByRole('heading', { name: 'TSMC' })).toBeTruthy();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('globe-hud')).toBeNull());
  });

  it('Enter on the globe opens the active asset', async () => {
    const user = userEvent.setup();
    const onSelectAsset = vi.fn();
    await renderWithScene({ onSelectAsset });
    screen.getByRole('group', { name: 'Stocks pinned at their headquarters' }).focus();
    await user.keyboard('{End}{Enter}');
    expect(onSelectAsset).toHaveBeenCalledWith('taiwan-semiconductor-manufacturing');
  });

  it('hovering a pin shows its HUD with tokens, premium, live safety and both actions', async () => {
    const user = userEvent.setup();
    const onSelectAsset = vi.fn();
    const onBuyAsset = vi.fn();
    const command = makeCommand({
      assetId: 'nvidia',
      token: { mint: NVDA_MINT, symbol: 'NVDAx', issuerId: 'xstocks' },
      metrics: {
        priceUsd: 179.5,
        referenceCloseUsd: 181.25,
        referenceDate: '2026-12-08',
        premiumPct: -0.97,
        reserveUsd: 1_000_000,
        session: 'CLOSED',
      },
    });
    await renderWithScene({ commands: [command], onSelectAsset, onBuyAsset });

    act(() => lastSceneProps().onHover('nvidia'));
    const hud = await screen.findByTestId('globe-hud');
    expect(within(hud).getByText('$179.50')).toBeTruthy();
    expect(within(hud).getByText('−1.0%')).toBeTruthy();
    expect(within(hud).getByText('vs close')).toBeTruthy();
    expect(await within(hud).findByText('NVDAx · NVDAon')).toBeTruthy();
    expect(await within(hud).findByText('OK to trade')).toBeTruthy();
    // One safety stream, for the hovered asset only.
    await waitFor(() =>
      expect(FakeEventSource.instances.map((source) => source.url)).toContain(
        `/api/stream/safety?mint=${NVDA_MINT}`,
      ),
    );

    await user.click(within(hud).getByRole('button', { name: 'Buy' }));
    expect(onBuyAsset).toHaveBeenCalledWith('nvidia');
    await user.click(within(hud).getByRole('button', { name: 'Details' }));
    expect(onSelectAsset).toHaveBeenCalledWith('nvidia');
  });

  it('hides Buy and says why when the live report blocks trading', async () => {
    safetyReport = safety({ isPaused: true, canTrade: false });
    await renderWithScene();
    act(() => lastSceneProps().onPick('nvidia'));
    const hud = screen.getByTestId('globe-hud');
    expect(await within(hud).findByText('Paused by issuer')).toBeTruthy();
    expect(within(hud).queryByRole('button', { name: 'Buy' })).toBeNull();
    expect(within(hud).getByRole('button', { name: 'Details' })).toBeTruthy();
  });

  it('keeps a hovered card briefly after the pointer leaves its pin, then closes it', async () => {
    await renderWithScene();
    // Only the grace timer is fake: the card's exit animation runs on real frames.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => lastSceneProps().onHover('amazon'));
      expect(screen.getByTestId('globe-hud')).toBeTruthy();
      act(() => lastSceneProps().onHover(null));
      act(() => vi.advanceTimersByTime(100));
      expect(screen.getByTestId('globe-hud')).toBeTruthy();
      act(() => vi.advanceTimersByTime(300));
      // The grace period is over: the card is leaving.
      expect(lastSceneProps().activeId).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    // Its exit fades it out, then it leaves the DOM.
    await waitFor(() => expect(screen.queryByTestId('globe-hud')).toBeNull());
  });

  describe('the floating card', () => {
    const SOLANA = { x: 0, y: 0, visible: true };

    /** jsdom has no layout: give the box and the card the sizes a 1440px screen would. */
    function layout() {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.hasAttribute('data-hud-card') ? 280 : 0;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.hasAttribute('data-hud-card') ? 220 : 0;
      });
      const box = screen.getByTestId('globe-box');
      Object.defineProperty(box, 'clientWidth', { configurable: true, value: 1440 });
      Object.defineProperty(box, 'clientHeight', { configurable: true, value: 836 });
    }

    function frame(x: number, y: number, visible = true) {
      act(() => lastSceneProps().onFrame({ active: { x, y, visible }, solana: SOLANA }));
    }

    function position() {
      const anchor = screen.getByTestId('globe-hud-anchor');
      const match = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(anchor.style.transform);
      return {
        x: Number(match?.[1]),
        y: Number(match?.[2]),
        side: anchor.dataset.side,
        visibility: anchor.style.visibility,
      };
    }

    afterEach(() => vi.restoreAllMocks());

    it('sits above the pin with its caret on it, and flips below near the top', async () => {
      await renderWithScene();
      layout();
      act(() => lastSceneProps().onHover('nvidia'));
      await screen.findByTestId('globe-hud');

      frame(700, 500);
      // Centred on the pin; its bottom edge 16px above it, so the pin and cursor stay visible.
      expect(position()).toMatchObject({ x: 560, y: 264, side: 'above', visibility: 'visible' });
      expect(screen.getByTestId('globe-hud-anchor').style.getPropertyValue('--hud-caret')).toBe(
        '140px',
      );

      frame(700, 100);
      // A flip snaps (sliding across the pin would cover it).
      expect(position()).toMatchObject({ x: 560, y: 116, side: 'below' });
    });

    it('takes the pointer only on the card, never on the space around it', async () => {
      await renderWithScene();
      act(() => lastSceneProps().onHover('nvidia'));
      const hud = await screen.findByTestId('globe-hud');
      expect(screen.getByTestId('globe-hud-anchor').className).toContain('pointer-events-none');
      expect(hud.closest('.pointer-events-auto')).toBeTruthy();
    });

    it('follows its pin smoothly while the globe turns', async () => {
      await renderWithScene();
      layout();
      act(() => lastSceneProps().onHover('nvidia'));
      await screen.findByTestId('globe-hud');
      frame(700, 500);
      frame(800, 500);
      const { x } = position();
      expect(x).toBeGreaterThan(560);
      expect(x).toBeLessThan(660);
      // It catches up on its own once the globe stops drawing.
      await waitFor(() => expect(position().x).toBe(660));
    });

    it('under reduced motion, moves at once and only fades in', async () => {
      await renderWithScene({}, true);
      layout();
      act(() => lastSceneProps().onHover('nvidia'));
      const card = (await screen.findByTestId('globe-hud')).closest<HTMLElement>('[data-hud-card]');
      expect(card?.style.transform ?? '').not.toMatch(/translate|scale/);
      frame(700, 500);
      frame(800, 500);
      expect(position().x).toBe(660);
    });

    it('enters with a short rise and a slight scale when motion is allowed', async () => {
      await renderWithScene();
      act(() => lastSceneProps().onHover('nvidia'));
      const card = (await screen.findByTestId('globe-hud')).closest<HTMLElement>('[data-hud-card]');
      expect(card?.style.transform).toMatch(/translateY\(6px\) scale\(0\.97\)/);
    });

    it('hides while its pin is behind the globe', async () => {
      await renderWithScene();
      layout();
      act(() => lastSceneProps().onPick('nvidia'));
      frame(700, 500, false);
      expect(position().visibility).toBe('hidden');
    });
  });

  it('folds the list into a Headquarters toggle on narrow desktops', async () => {
    const user = userEvent.setup();
    await renderWithScene();
    const toggle = screen.getByRole('button', { name: /^Headquarters/ });
    const list = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(list?.getAttribute('aria-label')).toBe('Stocks on the globe');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(list?.className).toContain('lg:max-xl:hidden');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(list?.className).not.toContain('lg:max-xl:hidden');
  });
});

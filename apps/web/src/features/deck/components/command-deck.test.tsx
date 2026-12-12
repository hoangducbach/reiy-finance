// @vitest-environment jsdom
import type { Command } from '@reiy/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionGlobalConfig } from 'motion/react';
import type * as MotionModule from 'motion/react';
import type { ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLiquidGlass } from '@/components/test-glass';
import { TooltipProvider } from '@/components/ui/tooltip';
import { makeCommand } from '@/features/commands/testing';
import { CommandDeck } from './command-deck';
import {
  UNAVAILABLE_WALLET_SESSION,
  WalletSessionContext,
  type WalletSession,
} from '@/features/wallet/wallet-session';

/** A tiny URL store, so `router.replace` re-renders like the real router. */
const nav = vi.hoisted(() => {
  let search = '';
  const listeners = new Set<() => void>();
  const set = (href: string) => {
    const index = href.indexOf('?');
    search = index === -1 ? '' : href.slice(index + 1);
    listeners.forEach((listener) => listener());
  };
  return {
    get search() {
      return search;
    },
    reset: (value = '') => {
      search = value;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push: vi.fn(set),
    replace: vi.fn(set),
    back: vi.fn(),
  };
});

const motionPrefs = vi.hoisted(() => ({ reduced: false }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/app',
  useSearchParams: () => {
    const search = useSyncExternalStore(nav.subscribe, () => nav.search);
    return new URLSearchParams(search);
  },
}));

const globeProps = vi.hoisted(() => vi.fn<(props: { commands?: readonly unknown[] }) => void>());

vi.mock('next/dynamic', () => ({
  default: () =>
    function FakeGlobe(props: {
      onSelectAsset?: (id: string) => void;
      commands?: readonly unknown[];
    }) {
      globeProps(props);
      return (
        <button type="button" onClick={() => props.onSelectAsset?.('sp500-tokenized-etf')}>
          Globe pin
        </button>
      );
    },
}));

// No WebGL in jsdom; the coin is decoration on the stage.
vi.mock('@/components/three/token-coin', () => ({ TokenCoin: () => null }));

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

  emit(name: string, data: unknown): void {
    this.readyState = 1;
    this.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(data) }));
  }

  static feed(): FakeEventSource {
    const source = FakeEventSource.instances.find((s) => s.url.startsWith('/api/stream/commands'));
    if (!source) throw new Error('no command stream');
    return source;
  }
}

class NoopIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

const WALLET = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

const buy = makeCommand({ id: 'buy', title: 'Buy S&P 500 ETF 1.0% below the NYSE close' });
const alert: Command = makeCommand({
  id: 'alert',
  type: 'safety_alert',
  assetId: 'paused-corp',
  assetName: 'Paused Corp',
  assetImage: null,
  token: { mint: 'PAUSx1111111111111111111111111111111111111', symbol: 'PAUSX', issuerId: null },
  title: 'PAUSX is paused by its issuer — trading is blocked',
  action: { kind: 'view' },
  severity: 'warning',
  metrics: { ...buy.metrics, priceUsd: 12.5, premiumPct: null, referenceCloseUsd: null },
});
const gap = makeCommand({
  id: 'gap',
  type: 'off_hours_gap',
  assetId: 'tesla',
  assetName: 'Tesla',
  token: { mint: 'TSLAx111111111111111111111111111111111111', symbol: 'TSLAX', issuerId: null },
  title: 'Tesla trades 2.0% above its last NYSE close while the market is closed',
  action: { kind: 'view' },
  severity: 'info',
  metrics: { ...buy.metrics, premiumPct: 2 },
});

const SCREENER = [
  { id: 'sp500-tokenized-etf', asset_type: 'etf', name: 'S&P 500 ETF', symbol: 'spy', image: null },
  { id: 'paused-corp', asset_type: 'stock', name: 'Paused Corp', symbol: 'paus', image: null },
  { id: 'tesla', asset_type: 'stock', name: 'Tesla', symbol: 'tsla', image: null },
  {
    id: 'nvidia',
    asset_type: 'stock',
    name: 'NVIDIA',
    symbol: 'nvda',
    image: null,
    tokenized_market_data: { current_price: 180 },
  },
  { id: 'gold', asset_type: 'commodity', name: 'Gold', symbol: 'xau', image: null },
];

const SAFE = {
  tradable: true,
  blockedReason: null,
  isPaused: false,
  inMultiplierTransitionWindow: false,
  isToken2022: true,
  permanentDelegate: null,
  transferHookProgramId: null,
};

const watchToken = (mint: string, symbol: string, overrides: object = {}) => ({
  mint,
  symbol,
  issuerId: 'xstocks-ecosystem',
  priceUsd: 100,
  reserveUsd: 1_000_000,
  premiumPct: 0,
  safety: SAFE,
  ...overrides,
});

const watchAsset = (assetId: string, assetName: string, ticker: string, token: object) => ({
  assetId,
  assetName,
  ticker,
  assetImage: null,
  reference: { closeUsd: 100, date: '2026-12-08' },
  displayMint: (token as { mint: string }).mint,
  tokens: [token],
});

/** The hub's watchlist: NVIDIA has no command, yet its row is complete. */
const WATCHLIST = {
  updatedAt: '2026-12-08T16:00:00.000Z',
  session: 'REGULAR',
  assets: [
    watchAsset('sp500-tokenized-etf', 'S&P 500 ETF', 'SPY', watchToken(buy.token.mint, 'SPYX')),
    watchAsset('paused-corp', 'Paused Corp', 'PAUS', watchToken(alert.token.mint, 'PAUSX')),
    watchAsset('tesla', 'Tesla', 'TSLA', watchToken(gap.token.mint, 'TSLAX')),
    watchAsset(
      'nvidia',
      'NVIDIA',
      'NVDA',
      watchToken('NVDAx11111111111111111111111111111111111111', 'NVDAX', {
        priceUsd: 180.5,
        premiumPct: -0.4,
        reserveUsd: 2_500_000,
      }),
    ),
  ],
};

/** Set by a test to make `GET /api/rwa/watchlist` fail (no retry: a 4xx) or change its session. */
const routeState = { watchlistFails: false, session: WATCHLIST.session };

function fetchRoutes(url: string): Response {
  if (url.startsWith('/api/rwa/watchlist')) {
    return routeState.watchlistFails
      ? Response.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 })
      : Response.json({
          data: { ...WATCHLIST, session: routeState.session },
          attribution: 'Powered by CoinGecko API',
        });
  }
  if (url.startsWith('/api/rwa/screener')) return Response.json({ data: SCREENER });
  if (url.endsWith('/balances')) {
    return Response.json({
      data: {
        attributes: {
          total_value_usd: '2767.8',
          balances: [
            {
              address: 'NVDAx11111111111111111111111111111111111111',
              symbol: 'NVDAX',
              name: 'NVIDIA xStock',
              balance: '12.5',
              value_usd: '2257.75',
            },
          ],
        },
      },
      attribution: 'Powered by CoinGecko API',
    });
  }
  if (url.endsWith('/pnl')) {
    return Response.json({
      data: { attributes: { total_realized_pnl_usd: '12.34', total_unrealized_pnl_usd: '-5.5' } },
    });
  }
  if (url.includes('/chart')) {
    return Response.json({
      data: {
        tokenized_prices: [
          [1, 590],
          [2, 592],
        ],
      },
    });
  }
  return Response.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 });
}

let fetchMock: ReturnType<typeof vi.fn>;

async function renderDeck(session: WalletSession = UNAVAILABLE_WALLET_SESSION) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <WalletSessionContext.Provider value={session}>
        <TooltipProvider>{children}</TooltipProvider>
      </WalletSessionContext.Provider>
    </QueryClientProvider>
  );
  const createEventSource = (url: string) => new FakeEventSource(url) as unknown as EventSource;
  return render(<CommandDeck createEventSource={createEventSource} />, { wrapper });
}

function emit(name: string, data: unknown) {
  act(() => FakeEventSource.feed().emit(name, data));
}

/** The current stage; a leaving copy is marked `data-exiting` (and inert) until its exit ends. */
async function stage(): Promise<HTMLElement> {
  const current = () =>
    screen.getAllByTestId('stage').filter((el) => !el.hasAttribute('data-exiting'));
  await waitFor(() => expect(current()).toHaveLength(1));
  return current()[0]!;
}

async function stageId(): Promise<string | undefined> {
  return (await stage()).dataset.commandId;
}

function queueTitles(): string[] {
  const list = screen.getByRole('list', { name: 'Up next' });
  return within(list)
    .getAllByRole('button')
    .map((button) => button.textContent ?? '');
}

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});

beforeEach(() => {
  motionPrefs.reduced = false;
  MotionGlobalConfig.skipAnimations = true;
  FakeEventSource.instances = [];
  routeState.watchlistFails = false;
  routeState.session = WATCHLIST.session;
  nav.reset();
  nav.push.mockClear();
  nav.replace.mockClear();
  stubLiquidGlass();
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver);
  vi.stubGlobal('EventSource', FakeEventSource);
  fetchMock = vi.fn(async (input: RequestInfo | URL) => fetchRoutes(String(input)));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(min-width: 1024px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CommandDeck', () => {
  it('puts the first command on stage with its one-sentence why, and queues the rest', async () => {
    await renderDeck();
    expect(screen.getByTestId('stage-skeleton')).toBeTruthy();

    emit('snapshot', { commands: [buy, alert, gap] });

    const stage = screen.getByTestId('stage');
    expect(within(stage).getByRole('heading', { level: 2 }).textContent).toBe(buy.title);
    expect(within(stage).getByText(/^SPYX costs \$594\.00, 1\.0% less than/)).toBeTruthy();
    const metrics = within(stage)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(metrics.slice(0, 4)).toEqual(['Price', 'vs close', 'Liquidity', 'Safety']);
    expect(within(stage).getByRole('button', { name: 'Buy $20 — SPYX' })).toBeTruthy();
    expect(within(stage).getByRole('button', { name: 'Why? — SPYX' })).toBeTruthy();
    expect(queueTitles().map((t) => t.includes(alert.title) || t.includes(gap.title))).toEqual([
      true,
      true,
    ]);
    // The severity is a word with an icon, never colour alone.
    expect(within(screen.getByRole('list', { name: 'Up next' })).getByText('Warning')).toBeTruthy();
    // Live data comes from the stream; the chart history from the chart route.
    await waitFor(() => expect(within(stage).getByTestId('chart-line')).toBeTruthy());
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
      '/api/rwa/assets/sp500-tokenized-etf/chart?days=1',
    );
  });

  it('shows the size and confidence tags on stage for a buy that has them', async () => {
    await renderDeck();
    const signalled = {
      ...buy,
      metrics: {
        ...buy.metrics,
        maxSizeUsd: 3_200,
        impactAt20Pct: 0.12,
        confidence: {
          level: 'uncommon' as const,
          sigma: 1.4,
          percentile: 85.7,
          sessions: 21,
          meanPremiumPct: -0.3,
          stdPremiumPct: 0.5,
        },
      },
    };
    emit('snapshot', { commands: [signalled, alert] });

    const stage = screen.getByTestId('stage');
    const tags = within(stage).getByRole('list', { name: 'Order size and signal strength' });
    expect(within(tags).getByText('Size ≤ $3,200 · impact 0.1% at $20')).toBeTruthy();
    expect(within(tags).getByRole('button', { name: /^Uncommon · 1\.4σ\./ })).toBeTruthy();
    expect(
      within(stage).getByText(/; only 3 of the last 21 NYSE sessions saw a gap this deep\.$/),
    ).toBeTruthy();
  });

  it('shows no signal tags on stage without the data', async () => {
    await renderDeck();
    emit('snapshot', { commands: [buy] });
    const stage = screen.getByTestId('stage');
    expect(
      within(stage).queryByRole('list', { name: 'Order size and signal strength' }),
    ).toBeNull();
  });

  it('shows the rail counts from the feed, the watchlist and the wallet', async () => {
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    emit('snapshot', { commands: [buy, alert, gap] });

    const rail = screen.getAllByRole('navigation', { name: 'Deck sections' })[0]!;
    expect(within(rail).getByRole('button', { name: 'Commands, 3' })).toBeTruthy();
    expect(within(rail).getByRole('button', { name: 'Alerts, 1' })).toBeTruthy();
    await waitFor(() =>
      expect(within(rail).getByRole('button', { name: 'Watchlist, 4' })).toBeTruthy(),
    );
    await waitFor(() =>
      expect(within(rail).getByRole('button', { name: 'Holdings, 1' })).toBeTruthy(),
    );
    expect(
      within(rail).getByRole('button', { name: 'Commands, 3' }).getAttribute('aria-current'),
    ).toBe('true');
  });

  it('switches modes through the URL and back', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [buy] });

    const tablist = screen.getAllByRole('tablist', { name: 'Deck view' })[0]!;
    await user.click(within(tablist).getByRole('tab', { name: 'Markets' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/app?view=markets', { scroll: false });
    expect(
      within(tablist).getByRole('tab', { name: 'Markets' }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Markets' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Markets' })).toBeTruthy();

    // Arrow keys move between tabs (automatic activation): Markets → Holdings → Globe.
    await user.keyboard('{ArrowRight}');
    expect(nav.replace).toHaveBeenLastCalledWith('/app?view=holdings', { scroll: false });
    await user.keyboard('{ArrowRight}');
    expect(nav.replace).toHaveBeenLastCalledWith('/app?view=globe', { scroll: false });
    expect(screen.getByRole('button', { name: 'Globe pin' })).toBeTruthy();

    await user.click(within(tablist).getByRole('tab', { name: 'Commands' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/app', { scroll: false });
    expect(screen.getByTestId('stage')).toBeTruthy();
  });

  it('opens on the mode in the URL', async () => {
    nav.reset('view=markets');
    await renderDeck();
    expect(screen.getByRole('tabpanel', { name: 'Markets' })).toBeTruthy();
  });

  it('moves the selection with J/K and the arrows, and announces it politely', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });

    await user.keyboard('j');
    expect(await stageId()).toBe('alert');
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toBe(`${alert.title}. 2 of 3.`);

    await user.keyboard('{ArrowDown}');
    expect(await stageId()).toBe('gap');
    await user.keyboard('j');
    expect(await stageId()).toBe('gap');
    await user.keyboard('k');
    await user.keyboard('{ArrowUp}');
    expect(await stageId()).toBe('buy');

    // A price tick (an upsert of the same command) changes nothing that is announced.
    const before = live.textContent;
    emit('upsert', { command: { ...buy, metrics: { ...buy.metrics, priceUsd: 593 } } });
    expect(live.textContent).toBe(before);
  });

  it('swaps the stage when a queue row is picked', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });

    await user.click(within(screen.getByRole('list', { name: 'Up next' })).getByText(gap.title));

    const current = await stage();
    expect(current.dataset.commandId).toBe('gap');
    expect(within(current).getByRole('heading', { level: 2 }).textContent).toBe(gap.title);
    expect(queueTitles().some((title) => title.includes(buy.title))).toBe(true);
  });

  it('keeps the stage filled when the selected command leaves the feed', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });
    await user.keyboard('j');

    emit('remove', { id: 'alert', reason: 'TRIGGER_GONE' });

    expect(await stageId()).toBe('gap');
  });

  it('opens the action with Enter and B, and the asset sheet for "Why?"', async () => {
    const user = userEvent.setup();
    const login = vi.fn(() => new Promise<void>(() => {}));
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-out', login });
    emit('snapshot', { commands: [buy, alert] });

    await user.keyboard('b');
    expect(login).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Why? — SPYX' }));
    expect(nav.push).toHaveBeenCalledWith(`/app?asset=sp500-tokenized-etf&mint=${buy.token.mint}`, {
      scroll: false,
    });
  });

  it('Enter on a "view" command opens the asset sheet', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [alert] });

    await user.keyboard('{Enter}');
    expect(nav.push).toHaveBeenCalledWith(`/app?asset=paused-corp&mint=${alert.token.mint}`, {
      scroll: false,
    });
  });

  it('filters the queue to alerts from the rail', async () => {
    const user = userEvent.setup();
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });

    const rail = screen.getAllByRole('navigation', { name: 'Deck sections' })[0]!;
    await user.click(within(rail).getByRole('button', { name: 'Alerts, 1' }));

    expect(await stageId()).toBe('alert');
    expect(screen.queryByRole('list', { name: 'Up next' })).toBeNull();
    expect(
      within(rail).getByRole('button', { name: 'Alerts, 1' }).getAttribute('aria-current'),
    ).toBe('true');
  });

  it('filters the market table with the pill tabs', async () => {
    const user = userEvent.setup();
    nav.reset('view=markets');
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });

    const table = await screen.findByRole('table');
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(5));
    const filters = screen.getByRole('group', { name: 'Filter markets' });

    // NVIDIA has no command, yet the watchlist gives it a token, price, gap and safety.
    const nvidiaRow = within(table).getByRole('button', { name: 'NVIDIA' }).closest('tr')!;
    expect(nvidiaRow.textContent).toContain('NVDAX');
    expect(nvidiaRow.textContent).toContain('$180.50');
    expect(within(nvidiaRow).getByText('Clear')).toBeTruthy();
    expect(within(table).queryByText('At trade')).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/rwa/screener'))).toBe(
      false,
    );

    await user.click(within(filters).getByRole('button', { name: /^Discount/ }));
    expect(
      within(filters)
        .getByRole('button', { name: /^Discount/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual([expect.stringContaining('S&P 500 ETF'), expect.stringContaining('NVIDIA')]);

    await user.click(within(filters).getByRole('button', { name: /^Blocked/ }));
    const blocked = within(table).getAllByRole('row').slice(1);
    expect(blocked).toHaveLength(1);
    expect(within(blocked[0]!).getByText('Blocked')).toBeTruthy();

    await user.click(within(filters).getByRole('button', { name: /^Premium/ }));
    expect(within(table).getAllByRole('row').slice(1)[0]?.textContent).toContain('Tesla');

    // Heat strip tiles carry the number, not only a tint.
    const strip = screen.getByRole('list', { name: 'Gap to NYSE close' });
    expect(
      within(strip).getByRole('button', { name: 'Tesla: +2.0% vs NYSE close' }).textContent,
    ).toContain('+2.0%');

    await user.click(within(filters).getByRole('button', { name: /^All/ }));
    await user.click(within(table).getByRole('button', { name: 'NVIDIA' }));
    // The row knows its token now, so the sheet opens on it.
    expect(nav.push).toHaveBeenCalledWith(
      '/app?view=markets&asset=nvidia&mint=NVDAx11111111111111111111111111111111111111',
      { scroll: false },
    );
  });

  it('falls back to the screener when the watchlist is unavailable', async () => {
    routeState.watchlistFails = true;
    nav.reset('view=markets');
    await renderDeck();
    emit('snapshot', { commands: [buy, alert, gap] });

    const table = await screen.findByRole('table');
    // Stocks and ETFs only: Gold is not listed.
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(5));
    const nvidiaRow = within(table).getByRole('button', { name: 'NVIDIA' }).closest('tr')!;
    expect(within(nvidiaRow).getByText('At trade')).toBeTruthy();
  });

  it('refetches the watchlist on feed events once it is stale, never on a timer', async () => {
    nav.reset('view=markets');
    await renderDeck();
    const watchlistCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/rwa/watchlist')).length;
    emit('snapshot', { commands: [buy] });
    await screen.findByRole('button', { name: 'NVIDIA' });
    expect(watchlistCalls()).toBe(1);

    // A feed event inside the 15 s stale window changes nothing.
    emit('upsert', { command: { ...buy, title: 'changed' } });
    expect(watchlistCalls()).toBe(1);

    const later = Date.now() + 16_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    try {
      emit('upsert', { command: { ...buy, title: 'changed again' } });
      await waitFor(() => expect(watchlistCalls()).toBe(2));
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it('asks to connect a wallet when signed out', async () => {
    await renderDeck({
      ...UNAVAILABLE_WALLET_SESSION,
      status: 'signed-out',
      login: vi.fn(async () => {}),
    });
    const you = screen.getByRole('complementary', { name: 'You' });
    expect(within(you).getByText(/Connect a wallet/)).toBeTruthy();
    expect(within(you).getByRole('button', { name: 'Connect wallet' })).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/wallets/'))).toBe(false);
  });

  it('shows the wallet value, PnL with signs and the holdings when connected', async () => {
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    const you = screen.getByRole('complementary', { name: 'You' });

    expect(await within(you).findByText('$2,767.80')).toBeTruthy();
    expect(within(you).getByText('+$12.34')).toBeTruthy();
    expect(within(you).getByText('−$5.50').className).not.toContain('text-positive');
    expect(
      within(within(you).getByRole('list', { name: 'Holdings' })).getByText('NVDAX'),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/rwa/wallets/${WALLET}/balances`,
      expect.anything(),
    );
    expect(fetchMock).toHaveBeenCalledWith(`/api/rwa/wallets/${WALLET}/pnl`, expect.anything());
  });

  it('opens a holding in its asset sheet, with the stock logo from the watchlist', async () => {
    const user = userEvent.setup();
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    const you = screen.getByRole('complementary', { name: 'You' });

    const row = await within(you).findByRole('button', { name: 'Open NVDAX' });
    await user.click(row);
    expect(nav.push).toHaveBeenCalledWith(
      '/app?asset=nvidia&mint=NVDAx11111111111111111111111111111111111111',
      { scroll: false },
    );
  });

  it('opens Holdings from the rail with every position and Buy / Sell', async () => {
    const user = userEvent.setup();
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    const rail = screen.getAllByRole('navigation', { name: 'Deck sections' })[0]!;

    await user.click(await within(rail).findByRole('button', { name: 'Holdings, 1' }));
    expect(nav.replace.mock.calls.at(-1)?.[0] ?? nav.push.mock.calls.at(-1)?.[0]).toContain(
      'view=holdings',
    );
  });

  it('lists positions with value, PnL and trade actions in the Holdings view', async () => {
    nav.reset('view=holdings');
    await renderDeck({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });

    const table = await screen.findByRole('table', { name: 'Your tokenized stock positions' });
    expect(within(table).getByRole('button', { name: 'NVIDIA' })).toBeTruthy();
    expect(within(table).getByText('$2,257.75')).toBeTruthy();
    expect(within(table).getByRole('button', { name: 'Buy NVDAX' })).toBeTruthy();
    expect(within(table).getByRole('button', { name: 'Sell NVDAX' })).toBeTruthy();
    expect(screen.getByText('Portfolio value')).toBeTruthy();
  });

  it('opens the asset sheet from a globe selection', async () => {
    const user = userEvent.setup();
    nav.reset('view=globe');
    await renderDeck();
    emit('snapshot', { commands: [buy] });

    await user.click(screen.getByRole('button', { name: 'Globe pin' }));
    expect(nav.push).toHaveBeenCalledWith(
      `/app?view=globe&asset=sp500-tokenized-etf&mint=${buy.token.mint}`,
      { scroll: false },
    );
  });

  it('lays Globe mode out full screen: rail, You and footer float as liquid glass', async () => {
    nav.reset('view=globe');
    const { container } = await renderDeck();
    emit('snapshot', { commands: [buy] });

    const root = container.querySelector('[data-deck-layout]');
    expect(root?.getAttribute('data-deck-layout')).toBe('immersive');
    // One screen on desktop: the globe fills it and the page does not scroll.
    expect(root?.className).toContain('lg:h-dvh');
    expect(root?.className).toContain('lg:overflow-hidden');

    const panels = [...container.querySelectorAll('[data-globe-panel]')];
    const rail = screen
      .getAllByRole('navigation', { name: 'Deck sections' })
      .find((nav) => nav.closest('[data-globe-panel]'));
    expect(rail?.closest('[data-slot="glass-panel"]')).toBeTruthy();
    const you = screen.getByRole('complementary', { name: 'You' });
    expect(you.closest('[data-globe-panel]')).toBeTruthy();
    // The attribution stays on screen in a glass footer (AGENTS.md invariant 6).
    const footer = panels.find((panel) => panel.tagName === 'FOOTER');
    expect(footer?.textContent).toContain('Powered by CoinGecko API');
    // The globe shares the deck's feed instead of opening its own.
    expect(globeProps).toHaveBeenLastCalledWith(expect.objectContaining({ commands: [buy] }));
  });

  it('keeps the column layout outside Globe mode', async () => {
    const { container } = await renderDeck();
    const root = container.querySelector('[data-deck-layout]');
    expect(root?.getAttribute('data-deck-layout')).toBe('columns');
    expect(container.querySelector('[data-globe-panel]')).toBeNull();
    expect(
      container.querySelector('[data-header-layout]')?.getAttribute('data-header-layout'),
    ).toBe('wide');
  });

  it('spans the header across the screen in Globe mode, in line with the glass panels', async () => {
    nav.reset('view=globe');
    const { container } = await renderDeck();
    const bar = container.querySelector<HTMLElement>('[data-header-layout]');
    expect(bar?.dataset.headerLayout).toBe('full-bleed');
    // The panels sit at `left-5` / `right-5`; the header content uses the same edge.
    expect(bar?.className).toContain('lg:px-5');
    expect(bar?.className).toContain('lg:max-w-none');
    const railPanel = container.querySelector('[data-globe-panel]')?.parentElement;
    expect(railPanel?.className).toContain('left-5');
  });

  it('says buy commands wait for the close when the feed is empty during the regular session', async () => {
    await renderDeck();
    emit('snapshot', { commands: [] });
    expect(
      await screen.findByRole('heading', {
        name: 'Nothing to act on while the US market is open.',
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Buy commands appear when the US market is closed. Safety alerts appear at any time.',
      ),
    ).toBeTruthy();
  });

  it('keeps the calm empty state while the US market is closed', async () => {
    routeState.session = 'CLOSED';
    await renderDeck();
    emit('snapshot', { commands: [] });
    expect(
      await screen.findByRole('heading', { name: 'Nothing to act on — markets are calm.' }),
    ).toBeTruthy();
    expect(screen.queryByText(/Buy commands appear/)).toBeNull();
  });

  it('has a skip link to main and one h1', async () => {
    await renderDeck();
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip.getAttribute('href')).toBe('#deck-main');
    expect(document.getElementById('deck-main')?.tagName).toBe('MAIN');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('slides the new stage in, and keeps the leaving copy out of reach', async () => {
    MotionGlobalConfig.skipAnimations = false;
    await renderDeck();
    emit('snapshot', { commands: [buy, alert] });
    const user = userEvent.setup();

    await user.keyboard('j');

    const stages = screen.getAllByTestId('stage');
    const leaving = stages.filter((el) => el.hasAttribute('data-exiting'));
    const entering = stages.find((el) => !el.hasAttribute('data-exiting'))!;
    expect(leaving).toHaveLength(1);
    expect(leaving[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(leaving[0]!.hasAttribute('inert')).toBe(true);
    expect(entering.dataset.commandId).toBe('alert');
    expect(entering.style.opacity).not.toBe('1');
  });

  it('swaps the stage at once under reduced motion', async () => {
    MotionGlobalConfig.skipAnimations = false;
    motionPrefs.reduced = true;
    await renderDeck();
    emit('snapshot', { commands: [buy, alert] });
    const user = userEvent.setup();

    await user.keyboard('j');

    const entering = screen.getAllByTestId('stage').find((el) => !el.hasAttribute('data-exiting'))!;
    expect(entering.dataset.commandId).toBe('alert');
    // No entrance: it is fully visible on its first frame.
    expect(entering.style.opacity === '' || entering.style.opacity === '1').toBe(true);
    expect(entering.style.transform === '' || entering.style.transform === 'none').toBe(true);
    await waitFor(() => expect(screen.getAllByTestId('stage')).toHaveLength(1));
  });
});

// @vitest-environment jsdom
import type { Command } from '@reiy/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionGlobalConfig } from 'motion/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as MotionModule from 'motion/react';
import { stubLiquidGlass } from '@/components/test-glass';
import { stubImageLoading } from '@/components/test-images';
import { UNAVAILABLE_WALLET_SESSION, WalletSessionContext } from '@/features/wallet/wallet-session';
import { makeCommand } from '../testing';
import { CommandFeed } from './command-feed';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));

const motionPrefs = vi.hoisted(() => ({ reduced: false }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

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

  /** A dropped stream: the browser keeps retrying (CONNECTING). */
  drop(): void {
    this.readyState = 0;
    this.dispatchEvent(new Event('error'));
  }

  /** A refused stream (4xx before it started): the browser gives up (CLOSED). */
  refuse(): void {
    this.readyState = 2;
    this.dispatchEvent(new Event('error'));
  }

  static latest(): FakeEventSource {
    const source = FakeEventSource.instances.at(-1);
    if (!source) throw new Error('no EventSource was created');
    return source;
  }
}

const createEventSource = (url: string) => new FakeEventSource(url) as unknown as EventSource;

const WALLET = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

function renderFeed(session = UNAVAILABLE_WALLET_SESSION): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <WalletSessionContext.Provider value={session}>{children}</WalletSessionContext.Provider>
    </QueryClientProvider>
  );
  render(<CommandFeed createEventSource={createEventSource} />, { wrapper });
}

function emit(name: string, data: unknown): void {
  act(() => FakeEventSource.latest().emit(name, data));
}

function titles(): string[] {
  const list = screen.getByRole('list', { name: 'Commands' });
  return within(list)
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent ?? '');
}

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
  metrics: {
    priceUsd: 12.5,
    referenceCloseUsd: null,
    referenceDate: null,
    premiumPct: null,
    reserveUsd: null,
    session: 'REGULAR',
  },
});

/** A buy with the spec §8.6 sizing and confidence. */
const SIGNALS = {
  maxSizeUsd: 12_000,
  impactAt20Pct: 0.0008,
  confidence: {
    level: 'rare' as const,
    sigma: 2.14,
    percentile: 100,
    sessions: 21,
    meanPremiumPct: -0.05,
    stdPremiumPct: 0.44,
  },
};

beforeAll(() => {
  // Exit animations finish at once, so removed cards leave the DOM on the next frame.
  MotionGlobalConfig.skipAnimations = true;
});

/** jsdom has no IntersectionObserver; BlurFade (motion's useInView) needs one. */
class NoopIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

beforeEach(() => {
  FakeEventSource.instances = [];
  router.push.mockClear();
  motionPrefs.reduced = false;
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver);
  stubLiquidGlass();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CommandFeed', () => {
  it('shows three skeleton cards until the snapshot arrives', () => {
    renderFeed();

    expect(FakeEventSource.latest().url).toBe('/api/stream/commands');
    expect(screen.getAllByTestId('command-skeleton')).toHaveLength(3);
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });

  it('offers sharing for listed tokens but not for the devnet demo token', () => {
    const demo = makeCommand({
      id: 'demo',
      assetId: 'reiy-demo',
      title: 'Buy Reiy Demo Stock 1.0% below the NYSE close',
      token: {
        mint: 'DEMo111111111111111111111111111111111111111',
        symbol: 'DEMO',
        issuerId: 'reiy-demo',
      },
    });
    renderFeed();
    emit('snapshot', { commands: [buy, demo] });

    expect(screen.getByRole('button', { name: 'Share SPYX' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share DEMO' })).toBeNull();
  });

  it('does not offer sharing on a take-profit command', () => {
    const takeProfit = makeCommand({
      id: 'tp',
      type: 'take_profit',
      title: 'Take profit on SPYX: up 6.0%',
      action: { kind: 'sell' },
    });
    renderFeed();
    emit('snapshot', { commands: [takeProfit] });

    expect(screen.queryByRole('button', { name: 'Share SPYX' })).toBeNull();
  });

  it('renders the commands of the snapshot in server order', () => {
    renderFeed();
    emit('snapshot', { commands: [alert, buy], attribution: 'Powered by CoinGecko API' });

    expect(screen.queryAllByTestId('command-skeleton')).toHaveLength(0);
    expect(titles()).toEqual([alert.title, buy.title]);
    expect(screen.getByRole('button', { name: 'Buy $20 — SPYX' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Why? — PAUSX' })).toBeTruthy();
    expect(screen.getByText('Opportunity')).toBeTruthy();
    expect(screen.getByText('Warning')).toBeTruthy();
    // A buy command's discount reads as a neutral fact, not as a red loss.
    const discount = screen.getByText('1.0% below NYSE close Dec 8');
    expect(discount.className).toContain('text-muted-foreground');
    expect(discount.className).not.toContain('text-negative');
    expect(discount.querySelector('svg')).toBeTruthy();
    expect(screen.queryByText('−1.0%')).toBeNull();
    expect(screen.getByText('reserve $5.0M')).toBeTruthy();
    // The session chip reads the first command's metrics.
    expect(screen.getByText('NYSE open')).toBeTruthy();
    expect(screen.getByText(/^updated /)).toBeTruthy();
  });

  it("shows a buy command's size and confidence as tags, with a one-sentence tooltip", async () => {
    renderFeed();
    const signalled = { ...buy, metrics: { ...buy.metrics, ...SIGNALS } };
    emit('snapshot', { commands: [signalled, alert] });

    const [buyCard, alertCard] = screen.getAllByRole('article');
    const tags = within(buyCard!).getByRole('list', { name: 'Order size and signal strength' });
    expect(within(tags).getByText('Size ≤ $12,000 · impact <0.01% at $20')).toBeTruthy();
    // The level is a word, not a colour; the tooltip says what it means.
    const tag = within(tags).getByRole('button', { name: /^Rare · 2\.1σ\. Today's discount/ });
    expect(tag.textContent).toBe('Rare · 2.1σ');
    await userEvent.hover(tag);
    expect(
      (await screen.findAllByText(/2\.1 standard deviations deeper than this token's usual gap/))
        .length,
    ).toBeGreaterThan(0);
    // Not on alerts, and not on a buy that carries neither.
    expect(
      within(alertCard!).queryByRole('list', { name: 'Order size and signal strength' }),
    ).toBeNull();
  });

  it('shows no signal tags when a buy has no sizing or confidence', () => {
    renderFeed();
    emit('snapshot', { commands: [buy] });
    expect(screen.queryByRole('list', { name: 'Order size and signal strength' })).toBeNull();
  });

  it('shows the size alone while the confidence is unknown', () => {
    renderFeed();
    const sized = { ...buy, metrics: { ...buy.metrics, ...SIGNALS, confidence: null } };
    emit('snapshot', { commands: [sized] });
    const tags = screen.getByRole('list', { name: 'Order size and signal strength' });
    expect(within(tags).getByText('Size ≤ $12,000 · impact <0.01% at $20')).toBeTruthy();
    expect(within(tags).queryByRole('button')).toBeNull();
  });

  it('shows the stock logo with the issuer badge left of the asset name, decoratively', async () => {
    stubImageLoading();
    const xstocksLogo = 'https://coin-images.coingecko.com/categories/images/20712/small/x.jpg';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/rwa/issuers/xstocks'
        ? Response.json({ data: { id: 'xstocks', name: 'xStocks', image: xstocksLogo } })
        : Response.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderFeed();
    emit('snapshot', { commands: [alert, buy], attribution: 'Powered by CoinGecko API' });

    const [alertCard, buyCard] = screen.getAllByRole('article');
    const buyLogo = buyCard!.querySelector('[data-slot="asset-logo"]') as HTMLElement;
    // Hidden from assistive tech: the asset name right next to it says the same.
    expect(buyLogo.getAttribute('aria-hidden')).toBe('true');
    expect(buyLogo.nextElementSibling?.textContent).toBe('S&P 500 ETF');
    expect(buyLogo.querySelector('img')?.getAttribute('src')).toBe(buy.assetImage);
    await waitFor(() =>
      expect(buyLogo.querySelector('[data-slot="asset-logo-badge"] img')?.getAttribute('src')).toBe(
        xstocksLogo,
      ),
    );
    // No logo and no issuer: the ticker letters, and no issuer request.
    const alertLogo = alertCard!.querySelector('[data-slot="asset-logo"]') as HTMLElement;
    expect(alertLogo.textContent).toBe('PA');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/rwa/issuers/xstocks']);
  });

  it('says when buy commands appear for an empty feed', () => {
    renderFeed();
    emit('snapshot', { commands: [] });

    expect(screen.getByText('Nothing to act on right now.')).toBeTruthy();
    expect(
      screen.getByText(
        'Buy commands appear when the US market is closed. Safety alerts appear at any time.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Commands' })).toBeNull();
  });

  it('applies upserts and removals', async () => {
    renderFeed();
    emit('snapshot', { commands: [buy] });

    emit('upsert', { command: alert });
    expect(titles()).toEqual([buy.title, alert.title]);

    emit('upsert', { command: { ...buy, title: 'Buy S&P 500 ETF 1.2% below the NYSE close' } });
    expect(titles()).toEqual(['Buy S&P 500 ETF 1.2% below the NYSE close', alert.title]);

    emit('remove', { id: 'buy', reason: 'TRIGGER_GONE' });
    await waitFor(() => expect(titles()).toEqual([alert.title]));
  });

  it('keeps the last commands and says it is reconnecting when the stream drops', () => {
    renderFeed();
    emit('snapshot', { commands: [buy] });

    act(() => FakeEventSource.latest().drop());

    expect(screen.getByRole('status').textContent).toContain('Reconnecting…');
    expect(screen.getByText(/^Reconnecting… last update/)).toBeTruthy();
    expect(titles()).toEqual([buy.title]);
    // No polling and no second stream: the browser's EventSource retries on its own.
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('shows an error when the server refuses the stream, and retries on request', async () => {
    const user = userEvent.setup();
    renderFeed();

    act(() => FakeEventSource.latest().refuse());

    expect(screen.getByRole('alert').textContent).toContain('The feed could not start.');
    // Neutral copy: the client cannot tell a server outage from a bad request.
    expect(screen.getByRole('alert').textContent).toContain('Live market data is unavailable');
    expect(screen.getByRole('alert').textContent).not.toMatch(/wallet/i);
    expect(screen.queryAllByTestId('command-skeleton')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByTestId('command-skeleton')).toHaveLength(3);
  });

  it('asks for a personal feed when a Solana wallet is connected', () => {
    renderFeed({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    expect(FakeEventSource.latest().url).toBe(`/api/stream/commands?wallet=${WALLET}`);
  });

  it('opens the asset sheet from the card and from its action', async () => {
    const user = userEvent.setup();
    renderFeed();
    emit('snapshot', { commands: [buy] });

    await user.click(screen.getByRole('button', { name: buy.title }));
    await user.click(screen.getByRole('button', { name: 'Buy $20 — SPYX' }));

    const href = `/?asset=sp500-tokenized-etf&mint=${buy.token.mint}`;
    expect(router.push).toHaveBeenNthCalledWith(1, href, { scroll: false });
    expect(router.push).toHaveBeenNthCalledWith(2, href, { scroll: false });
  });

  it('keeps the signed colour for a real move vs the close', () => {
    renderFeed();
    const gap = makeCommand({
      id: 'gap',
      type: 'off_hours_gap',
      title: 'S&P 500 ETF trades 2.0% below its last NYSE close while the market is closed',
      action: { kind: 'view' },
      severity: 'info',
      metrics: { ...buy.metrics, premiumPct: -2 },
    });
    emit('snapshot', { commands: [gap] });

    expect(screen.getByText('vs NYSE close Dec 8')).toBeTruthy();
    expect(screen.getByText('−2.0%').closest('span')?.className).toContain('text-negative');
  });

  it('starts the trade from a buy action when signed in, without opening the sheet', async () => {
    const user = userEvent.setup();
    renderFeed({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    emit('snapshot', { commands: [buy] });

    await user.click(screen.getByRole('button', { name: 'Buy $20 — SPYX' }));

    expect(await screen.findByRole('heading', { name: 'How much to spend?' })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens the wallet login from a buy action when signed out', async () => {
    const user = userEvent.setup();
    const login = vi.fn(() => new Promise<void>(() => {}));
    renderFeed({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-out', login });
    emit('snapshot', { commands: [buy] });

    await user.click(screen.getByRole('button', { name: 'Buy $20 — SPYX' }));

    expect(login).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('explains a "Why?" command in the sheet even when signed in', async () => {
    const user = userEvent.setup();
    renderFeed({ ...UNAVAILABLE_WALLET_SESSION, status: 'signed-in', address: WALLET });
    emit('snapshot', { commands: [alert] });

    await user.click(screen.getByRole('button', { name: 'Why? — PAUSX' }));
    expect(router.push).toHaveBeenCalledWith(`/?asset=paused-corp&mint=${alert.token.mint}`, {
      scroll: false,
    });
  });

  it('reaches the card with the keyboard', async () => {
    const user = userEvent.setup();
    renderFeed();
    emit('snapshot', { commands: [buy] });

    await user.tab();
    expect(document.activeElement?.textContent).toBe(buy.title);
    await user.keyboard('{Enter}');
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('lights the top card with a beam and warnings with a warning shine, one edge per card', () => {
    renderFeed();
    const second = makeCommand({ id: 'second', title: 'Second buy' });
    emit('snapshot', { commands: [buy, alert, second] });

    const cards = within(screen.getByRole('list', { name: 'Commands' })).getAllByRole('article');
    expect(cards.map((card) => card.getAttribute('data-edge'))).toEqual(['beam', 'shine', null]);
    const beam = within(cards[0]!).getByTestId('command-beam');
    expect(beam.getAttribute('aria-hidden')).toBe('true');
    expect(beam.className).toContain('pointer-events-none');
    const shine = within(cards[1]!).getByTestId('command-shine');
    expect(shine.getAttribute('aria-hidden')).toBe('true');
    expect(shine.className).toContain('motion-safe:animate-shine');
    expect(screen.getAllByTestId('command-entrance')).toHaveLength(3);
  });

  it('keeps the warning shine, not a beam, when a warning tops the feed', () => {
    renderFeed();
    emit('snapshot', { commands: [alert, buy] });

    const cards = within(screen.getByRole('list', { name: 'Commands' })).getAllByRole('article');
    expect(cards.map((card) => card.getAttribute('data-edge'))).toEqual(['shine', null]);
    expect(screen.queryByTestId('command-beam')).toBeNull();
  });

  it('drops the entrance, the beam and the live shimmer with reduced motion', () => {
    motionPrefs.reduced = true;
    renderFeed();
    emit('snapshot', { commands: [buy, alert] });

    expect(titles()).toEqual([buy.title, alert.title]);
    expect(screen.queryAllByTestId('command-entrance')).toHaveLength(0);
    expect(screen.queryByTestId('command-beam')).toBeNull();
    // The warning shine stays, but only animates under `motion-safe`.
    expect(screen.getByTestId('command-shine').className).toContain('motion-safe:');
    expect(screen.getByText('NYSE closed').className).toContain('motion-reduce:animate-none');
  });

  it('sweeps light over the session pill only while the stream is live', () => {
    renderFeed();
    emit('snapshot', { commands: [alert] });
    const pill = screen.getByText('NYSE open');
    expect(pill.hasAttribute('data-live')).toBe(true);
    // Reduced motion stops the sweep in CSS; the label itself never depends on it.
    expect(pill.className).toContain('motion-reduce:animate-none');

    act(() => FakeEventSource.latest().drop());
    expect(screen.getByText('NYSE open').hasAttribute('data-live')).toBe(false);
  });
});

// @vitest-environment jsdom
import type { TokenSafetyReport } from '@reiy/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as MotionModule from 'motion/react';
import { stubLiquidGlass } from '@/components/test-glass';
import { stubImageLoading } from '@/components/test-images';
import { makeCommand } from '@/features/commands/testing';
import type { WalletSession } from '@/features/wallet/types';
import { UNAVAILABLE_WALLET_SESSION, WalletSessionContext } from '@/features/wallet/wallet-session';
import { AssetSheet, type AssetSheetProps } from './asset-sheet';

const motionPrefs = vi.hoisted(() => ({ reduced: false }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

const X = 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4';
const O = 'GGfoM4FJeQ8CXTXhaWiekqRQAtYVDNAKHDdJAu8PrHtm';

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

  static find(prefix: string): FakeEventSource {
    const source = FakeEventSource.instances.filter((s) => s.url.startsWith(prefix)).at(-1);
    if (!source) throw new Error(`no EventSource for ${prefix}`);
    return source;
  }
}

function safety(overrides: Partial<TokenSafetyReport> = {}): TokenSafetyReport {
  return {
    mint: X,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: 'Dele1111111111111111111111111111',
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
}

const ASSET = {
  id: 'sp500-tokenized-etf',
  name: 'S&P 500 ETF',
  symbol: 'spy',
  image: {
    thumb: 'https://coin-images.coingecko.com/coins/images/66695/thumb/spy.png',
    small: 'https://coin-images.coingecko.com/coins/images/66695/small/spy.png',
    large: 'https://coin-images.coingecko.com/coins/images/66695/large/spy.png',
  },
  solanaTokens: [
    { symbol: 'SPYX', issuer_details: { id: 'xstocks', name: 'xStocks' }, solanaMint: X },
    {
      symbol: 'SPYON',
      issuer_details: { id: 'ondo', name: 'Ondo Global Markets' },
      solanaMint: O,
    },
  ],
};

const SPY_LOGO = ASSET.image.small;
const issuerLogo = (id: string) => `https://coin-images.coingecko.com/categories/images/${id}.jpg`;

type Route = (url: string) => { status: number; body: unknown } | undefined;

function stubFetch(route: Route) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const answer = route(url) ?? {
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: url } },
    };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const defaultRoutes: Route = (url) => {
  if (url === '/api/rwa/assets/sp500-tokenized-etf') return { status: 200, body: { data: ASSET } };
  if (url.startsWith('/api/rwa/tokens/prices')) {
    return {
      status: 200,
      body: {
        data: {
          token_prices: { [X]: '594', [O]: '595.2' },
          total_reserve_in_usd: { [X]: '5000000', [O]: '3000000' },
        },
        attribution: 'Powered by CoinGecko API',
      },
    };
  }
  if (url.startsWith('/api/rwa/issuers/')) {
    const id = url.slice('/api/rwa/issuers/'.length);
    return { status: 200, body: { data: { id, name: id, image: issuerLogo(id) } } };
  }
  if (url === `/api/rwa/tokens/${X}/safety`) return { status: 200, body: { data: safety() } };
  if (url === `/api/rwa/tokens/${O}/safety`) {
    return { status: 200, body: { data: safety({ mint: O, permanentDelegate: null }) } };
  }
  return undefined;
};

const command = makeCommand();

const SIGNED_IN: WalletSession = {
  ...UNAVAILABLE_WALLET_SESSION,
  status: 'signed-in',
  address: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
};

function renderSheet(
  props: Partial<AssetSheetProps> = {},
  session: WalletSession = UNAVAILABLE_WALLET_SESSION,
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <WalletSessionContext.Provider value={session}>{children}</WalletSessionContext.Provider>
    </QueryClientProvider>
  );
  const handlers = { onClose: vi.fn(), onSelectMint: vi.fn(), onTrade: vi.fn() };
  const element = (next: Partial<AssetSheetProps>) => (
    <AssetSheet
      assetId="sp500-tokenized-etf"
      mint={X}
      command={command}
      {...handlers}
      {...props}
      {...next}
    />
  );
  const { rerender } = render(element({}), { wrapper });
  return { ...handlers, rerender: (next: Partial<AssetSheetProps>) => rerender(element(next)) };
}

/** The token row (a toggle button) whose text names `symbol`. */
function tokenButton(symbol: string): HTMLElement {
  return screen
    .getAllByRole('button')
    .find((button) => button.hasAttribute('aria-pressed') && button.textContent?.includes(symbol))!;
}

beforeEach(() => {
  motionPrefs.reduced = false;
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  stubLiquidGlass();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AssetSheet', () => {
  it('lists every Solana token with issuer, price, premium, reserve and badges', async () => {
    stubFetch(defaultRoutes);
    renderSheet();

    expect(await screen.findByRole('heading', { name: 'S&P 500 ETF' })).toBeTruthy();
    expect(await screen.findByText('SPY · US stock', { exact: false })).toBeTruthy();
    expect(screen.getByText('NYSE previous close $600.00 · Dec 8')).toBeTruthy();
    expect(screen.getByText('Ways to own S&P 500 ETF on Solana')).toBeTruthy();

    const spyx = await screen.findByText('$594.00');
    const xRow = spyx.closest('button')!;
    expect(within(xRow).getByText('xStocks')).toBeTruthy();
    expect(within(xRow).getByText('−1.0%')).toBeTruthy();
    expect(within(xRow).getByText('reserve $5.0M')).toBeTruthy();
    expect(within(xRow).getByText('Cheapest')).toBeTruthy();
    expect(within(xRow).getByText('Deepest')).toBeTruthy();
    expect(xRow.getAttribute('aria-pressed')).toBe('true');

    const oRow = tokenButton('SPYON');
    expect(within(oRow).getByText('Ondo Global Markets')).toBeTruthy();
    expect(within(oRow).getByText('−0.8%')).toBeTruthy();
    expect(within(oRow).queryByText('Cheapest')).toBeNull();
    expect(oRow.getAttribute('aria-pressed')).toBe('false');

    // CoinGecko attribution lives once, in the site footer (AGENTS.md invariant 6).
    expect(screen.queryByRole('link', { name: 'Powered by CoinGecko API' })).toBeNull();
  });

  it('shows the stock logo by the title and on every row, with the issuer as a badge', async () => {
    stubImageLoading();
    stubFetch(defaultRoutes);
    renderSheet();

    const title = await screen.findByRole('heading', { name: 'S&P 500 ETF' });
    const header = title.parentElement!.querySelector('[data-slot="asset-logo"]') as HTMLElement;
    // Decorative next to the title, and the detail's `small` logo.
    expect(header.getAttribute('aria-hidden')).toBe('true');
    expect(header.querySelector('img')?.getAttribute('src')).toBe(SPY_LOGO);
    expect(header.querySelector('img')?.getAttribute('width')).toBe('56');
    await screen.findByText('$594.00');

    for (const [symbol, issuer] of [
      ['SPYX', 'xstocks'],
      ['SPYON', 'ondo'],
    ] as const) {
      const row = tokenButton(symbol);
      const logo = row.querySelector('[data-slot="asset-logo"]') as HTMLElement;
      expect(logo.getAttribute('aria-hidden')).toBe('true');
      expect(logo.querySelector('img')?.getAttribute('src')).toBe(SPY_LOGO);
      await waitFor(() =>
        expect(logo.querySelector('[data-slot="asset-logo-badge"] img')?.getAttribute('src')).toBe(
          issuerLogo(issuer),
        ),
      );
    }
    // The row's accessible name stays the token's own text.
    expect(tokenButton('SPYON').textContent?.startsWith('SPYON')).toBe(true);
  });

  it('opens one price stream for the asset mints and applies live prices', async () => {
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByText('$594.00');

    const prices = FakeEventSource.find('/api/stream/prices');
    expect(prices.url).toBe(`/api/stream/prices?mints=${[X, O].sort().join(',')}`);
    expect(
      FakeEventSource.instances.filter((s) => s.url.startsWith('/api/stream/prices')),
    ).toHaveLength(1);

    act(() => prices.emit('price', { mint: O, priceUsd: 590, ts: 1 }));

    const oRow = tokenButton('SPYON');
    expect(within(oRow).getByText('$590.00')).toBeTruthy();
    expect(within(oRow).getByText('Cheapest')).toBeTruthy();
    // The REST reserve stays when the stream only carries a price.
    expect(within(oRow).getByText('reserve $3.0M')).toBeTruthy();
  });

  it('explains safety in plain words and follows the safety stream', async () => {
    stubFetch(defaultRoutes);
    renderSheet();

    expect(await screen.findByText('OK to trade.')).toBeTruthy();
    expect(screen.getByText(/The issuer can move or burn this token in any wallet/)).toBeTruthy();

    const stream = FakeEventSource.find('/api/stream/safety');
    expect(stream.url).toBe(`/api/stream/safety?mint=${X}`);
    act(() =>
      stream.emit(
        'safety',
        safety({ isPaused: true, canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
      ),
    );

    expect(screen.getByText('Trading is paused by the issuer.')).toBeTruthy();
    expect(screen.queryByText('OK to trade.')).toBeNull();
  });

  it('ignores safety events for another mint', async () => {
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByText('OK to trade.');

    act(() =>
      FakeEventSource.find('/api/stream/safety').emit(
        'safety',
        safety({ mint: O, isPaused: true, canTrade: false }),
      ),
    );
    expect(screen.getByText('OK to trade.')).toBeTruthy();
  });

  it('selects another token through the URL callback', async () => {
    stubFetch(defaultRoutes);
    const { onSelectMint } = renderSheet();
    await screen.findByText('$594.00');

    await userEvent.setup().click(tokenButton('SPYON'));
    expect(onSelectMint).toHaveBeenCalledWith(O);
  });

  it('tilts the token rows in 3D and keeps focus on a row when it becomes the selected one', async () => {
    stubFetch(defaultRoutes);
    const { rerender } = renderSheet();
    await screen.findByText('$594.00');

    expect(tokenButton('SPYX').hasAttribute('data-tilt')).toBe(true);
    const ondo = tokenButton('SPYON');
    expect(ondo.hasAttribute('data-tilt')).toBe(true);

    ondo.focus();
    rerender({ mint: O });
    expect(ondo.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(ondo);
  });

  it('keeps the token rows flat on touch screens', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 768px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByText('$594.00');

    expect(tokenButton('SPYX').hasAttribute('data-tilt')).toBe(false);
  });

  it('keeps the token rows flat with reduced motion', async () => {
    motionPrefs.reduced = true;
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByText('$594.00');

    expect(tokenButton('SPYX').hasAttribute('data-tilt')).toBe(false);
    expect(tokenButton('SPYON').hasAttribute('data-tilt')).toBe(false);
  });

  it('shows a read-only trade preview when wallets are not configured', async () => {
    stubFetch(defaultRoutes);
    const { onTrade } = renderSheet();

    const button = await screen.findByRole('button', { name: 'Wallet not configured' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    const amount = screen.getByLabelText('Amount') as HTMLInputElement;
    expect(amount.value).toBe('20');
    expect(amount.readOnly).toBe(true);
    expect(screen.getByText(/this is a preview/)).toBeTruthy();
    expect(onTrade).not.toHaveBeenCalled();
  });

  it('lights the sheet with a static, decorative backdrop', async () => {
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByRole('heading', { name: 'S&P 500 ETF' });
    const sheet = screen.getByRole('dialog');
    const backdrop = sheet.querySelector('[data-slot="trade-backdrop"]')!;
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop.className).toContain('pointer-events-none');
    // Rays stay in the trade dialog; the sheet's long read keeps still light.
    expect(sheet.querySelector('[data-slot="trade-backdrop-rays"]')).toBeNull();
  });

  it('keeps the quick amounts read-only in the preview', async () => {
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByRole('button', { name: 'Wallet not configured' });
    const quick = screen.getByRole('group', { name: 'Quick amounts' });
    for (const chip of within(quick).getAllByRole('button')) {
      expect((chip as HTMLButtonElement).disabled).toBe(true);
    }
    expect(within(quick).getByRole('button', { name: '$20' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('reviews a buy of the command token through the command', async () => {
    const user = userEvent.setup();
    stubFetch(defaultRoutes);
    const { onTrade } = renderSheet({}, SIGNED_IN);
    await screen.findByText('OK to trade.');

    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '30');
    await user.click(screen.getByRole('button', { name: 'Review order' }));

    expect(onTrade).toHaveBeenCalledWith({ kind: 'command', command }, '30');
  });

  it('quotes any other token of the asset directly, with its issuer id', async () => {
    const user = userEvent.setup();
    stubFetch(defaultRoutes);
    const { onTrade } = renderSheet({ mint: O }, SIGNED_IN);
    await screen.findByText('OK to trade.');

    await user.click(screen.getByRole('button', { name: 'Review order' }));

    expect(onTrade).toHaveBeenCalledWith(
      {
        kind: 'asset',
        assetId: 'sp500-tokenized-etf',
        assetName: 'S&P 500 ETF',
        assetImage: SPY_LOGO,
        token: { mint: O, symbol: 'SPYON', issuerId: 'ondo' },
      },
      '20',
    );
  });

  it('asks a signed-out user to sign in as part of the review', async () => {
    stubFetch(defaultRoutes);
    renderSheet({}, { ...SIGNED_IN, status: 'signed-out', address: null });
    expect(await screen.findByRole('button', { name: 'Sign in and review' })).toBeTruthy();
  });

  it('never offers to buy the devnet demo token', async () => {
    const demo = makeCommand({
      assetId: 'reiy-demo',
      assetName: 'Reiy Demo Stock (devnet)',
      token: { mint: X, symbol: 'DEMOx', issuerId: 'reiy-demo' },
    });
    stubFetch((url) => (url.startsWith('/api/rwa/assets/') ? undefined : defaultRoutes(url)));
    renderSheet({ assetId: 'reiy-demo', command: demo }, SIGNED_IN);

    expect(await screen.findByRole('button', { name: 'Not for sale' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review order' })).toBeNull();
  });

  it('hides while suspended for the wallet login, keeping its place', async () => {
    stubFetch(defaultRoutes);
    renderSheet({ suspended: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never offers a buy while the safety guard blocks the token', async () => {
    stubFetch((url) =>
      url === `/api/rwa/tokens/${X}/safety`
        ? { status: 200, body: { data: safety({ isPaused: true, canTrade: false }) } }
        : defaultRoutes(url),
    );
    renderSheet();

    expect(await screen.findByText('Trading is paused by the issuer.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trading blocked' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /^Buy |Review order|Wallet not configured/ }),
    ).toBeNull();
    expect(
      screen.getByText('SPYX cannot be traded until the issuer lifts the block.'),
    ).toBeTruthy();
  });

  it('opens a single safety stream for the selected token', async () => {
    stubFetch(defaultRoutes);
    renderSheet();
    await screen.findByText('OK to trade.');

    const streams = FakeEventSource.instances.filter((s) => s.url.startsWith('/api/stream/safety'));
    expect(streams.map((s) => s.url)).toEqual([`/api/stream/safety?mint=${X}`]);
  });

  it('falls back to the command token when the asset is unknown to market data', async () => {
    const demo = makeCommand({
      assetId: 'reiy-demo',
      assetName: 'Reiy Demo Stock (devnet)',
      assetImage: null,
      token: { mint: X, symbol: 'DEMOx', issuerId: 'reiy-demo' },
    });
    const fetchMock = stubFetch((url) =>
      url.startsWith('/api/rwa/assets/') ? undefined : defaultRoutes(url),
    );
    renderSheet({ assetId: 'reiy-demo', command: demo });

    expect(await screen.findByText('DEMOx')).toBeTruthy();
    const title = screen.getByRole('heading', { name: 'Reiy Demo Stock (devnet)' });
    // No logo for the devnet token: the name's first letters, and no issuer lookup.
    expect(title.parentElement!.querySelector('[data-slot="asset-logo"]')?.textContent).toBe('RE');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContainEqual(
      expect.stringContaining('/api/rwa/issuers/'),
    );
    expect(screen.queryByText('We could not find this asset.')).toBeNull();
  });

  it('says so when the asset cannot be found and no command describes it', async () => {
    stubFetch(() => undefined);
    renderSheet({ assetId: 'unknown-asset', mint: null, command: null });

    expect(await screen.findByText('We could not find this asset.')).toBeTruthy();
  });

  it('closes through the callback', async () => {
    stubFetch(defaultRoutes);
    const { onClose } = renderSheet();
    await screen.findByText('$594.00');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

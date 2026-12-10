// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubImageLoading } from '@/components/test-images';
import { LogoCloud } from './logo-cloud';
import { stubLandingBrowser } from './test-env';

const STOCKS = [
  {
    id: 'nvidia',
    name: 'Nvidia',
    symbol: 'nvda',
    image: 'https://coin-images.coingecko.com/n.png',
  },
  { id: 'tesla', name: 'Tesla', symbol: 'tsla', image: 'https://coin-images.coingecko.com/t.png' },
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch({ stocksFail = false } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/rwa/screener')) {
        return stocksFail
          ? json({ error: { code: 'UPSTREAM_ERROR', message: 'Upstream failed' } }, 502)
          : json({ data: STOCKS });
      }
      const id = url.split('/').pop() ?? '';
      return json({ data: { id, name: id, image: null } });
    }),
  );
}

function renderCloud() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LogoCloud />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LogoCloud', () => {
  it('names the section and shows a skeleton while the stocks load', () => {
    stubLandingBrowser();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    renderCloud();
    expect(screen.getByRole('heading', { level: 2, name: 'Tokenized on Solana' })).toBeTruthy();
    expect(screen.getByTestId('logo-skeleton').getAttribute('aria-hidden')).toBe('true');
  });

  it('gives assistive tech one list; the marquee copy is hidden and inert', async () => {
    stubLandingBrowser();
    stubImageLoading();
    stubFetch();
    renderCloud();

    await screen.findAllByText('Nvidia');
    const lists = screen.getAllByRole('list');
    expect(lists).toHaveLength(1);
    const items = within(lists[0]!).getAllByRole('listitem');
    // Each pill's text, without the logo's fallback letters.
    expect(items.map((item) => item.querySelector('span.flex-col')?.textContent)).toEqual([
      'SolanaNetwork',
      'xStocksIssuer',
      'NvidiaNVDA',
      'OndoIssuer',
      'TeslaTSLA',
    ]);
    const copies = screen.getByTestId('logo-marquee').firstElementChild!.children;
    expect(copies).toHaveLength(2);
    expect(copies[1]!.getAttribute('aria-hidden')).toBe('true');
    expect(copies[1]!.hasAttribute('inert')).toBe(true);
  });

  it('can be paused from the keyboard', async () => {
    stubLandingBrowser();
    stubFetch();
    renderCloud();

    const pause = await screen.findByRole('button', { name: 'Pause logos' });
    expect(pause.getAttribute('aria-pressed')).toBe('false');
    pause.focus();
    await userEvent.keyboard('{Enter}');
    expect(pause.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('logo-marquee').dataset.paused).toBe('true');
  });

  it('shows only the Solana and issuer pills when the stocks cannot load', async () => {
    stubLandingBrowser();
    stubFetch({ stocksFail: true });
    renderCloud();

    await screen.findByText('Solana');
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.dataset.kind)).toEqual(['network', 'issuer', 'issuer']);
    expect(screen.queryByTestId('logo-marquee')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause logos' })).toBeNull();
  });

  it('sits still in a wrapped list under reduced motion', async () => {
    stubLandingBrowser({ reducedMotion: true });
    stubFetch();
    renderCloud();

    await screen.findByText('Tesla');
    expect(screen.queryByTestId('logo-marquee')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause logos' })).toBeNull();
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(5);
  });
});

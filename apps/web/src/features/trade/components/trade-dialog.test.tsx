// @vitest-environment jsdom
import type { Command, TokenSafetyReport } from '@reiy/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLiquidGlass } from '@/components/test-glass';
import { stubImageLoading } from '@/components/test-images';
import { makeCommand } from '@/features/commands/testing';
import { UNAVAILABLE_WALLET_SESSION, WalletSessionContext } from '@/features/wallet/wallet-session';
import type { WalletSession } from '@/features/wallet/types';
import type { CommandPrepareData, TradeRequest } from '../api';
import { useTradeFlow, type TradeFlow } from '../use-trade-flow';
import { TradeDialog } from './trade-dialog';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const TAKER = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const X = 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4';
const O = 'GGfoM4FJeQ8CXTXhaWiekqRQAtYVDNAKHDdJAu8PrHtm';
const UNSIGNED = Uint8Array.of(1, 2, 3, 4, 5);
const UNSIGNED_B64 = 'AQIDBAU=';
const SIGNED = Uint8Array.of(200, 201, 202, 203);
const SIGNED_B64 = Buffer.from(SIGNED).toString('base64');

const buyCommand = makeCommand();
const sellCommand: Command = makeCommand({
  type: 'take_profit',
  title: 'You are up 7.0% on S&P 500 ETF — sell half?',
  action: { kind: 'sell' },
  severity: 'opportunity',
});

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

function prepared(overrides: Partial<CommandPrepareData> = {}): CommandPrepareData {
  return {
    requestId: 'req-1',
    transaction: UNSIGNED_B64,
    inAmount: '25000000',
    outAmount: '4208754',
    gasless: true,
    router: 'metis',
    feeBps: 10,
    expireAt: String(Math.floor(Date.now() / 1000) + 600),
    safety: safety(),
    commandId: buyCommand.id,
    chosen: {
      mint: X,
      symbol: 'SPYX',
      issuerId: 'xstocks',
      shares: '0.04208754',
      outAmount: '4208754',
    },
    alternatives: [
      {
        mint: O,
        symbol: 'SPYON',
        issuerId: 'ondo',
        shares: '0.041912',
        chosenAdvantagePct: 0.42,
        skipReason: null,
      },
      {
        mint: 'PAUSx1111111111111111111111111111111111111',
        symbol: 'SPYB',
        issuerId: null,
        shares: null,
        chosenAdvantagePct: null,
        skipReason: 'ORDER_NOT_BUILDABLE',
      },
    ],
    explanation: 'SPYX gives 0.4% more S&P 500 ETF shares than SPYON for $25 after fees.',
    ...overrides,
  };
}

type Answer = { status: number; body: unknown };
interface Call {
  url: string;
  body: Record<string, unknown>;
}

const ISSUERS_PATH = '/api/rwa/issuers/';
const issuerLogo = (id: string) => `https://coin-images.coingecko.com/categories/images/${id}.jpg`;

function stubFetch(routes: Record<string, Answer | Answer[]>) {
  const calls: Call[] = [];
  const queues = Object.fromEntries(
    Object.entries(routes).map(([path, answer]) => [
      path,
      Array.isArray(answer) ? [...answer] : answer,
    ]),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      // Issuer badges load their logo on their own; the trade calls are what these tests check.
      if (url.startsWith(ISSUERS_PATH)) {
        const id = url.slice(ISSUERS_PATH.length);
        return new Response(JSON.stringify({ data: { id, name: id, image: issuerLogo(id) } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      const route = queues[url];
      const answer = Array.isArray(route) ? (route.length > 1 ? route.shift() : route[0]) : route;
      if (!answer) throw new Error(`unexpected request ${url}`);
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

function signedIn(overrides: Partial<WalletSession> = {}): WalletSession {
  return {
    ...UNAVAILABLE_WALLET_SESSION,
    status: 'signed-in',
    address: TAKER,
    login: vi.fn(async () => {}),
    signTransaction: vi.fn(async () => SIGNED),
    ...overrides,
  };
}

let flow: TradeFlow;
function Harness({ onSeeCommands }: { onSeeCommands?: () => void }) {
  flow = useTradeFlow({ onSeeCommands });
  return <TradeDialog flow={flow} />;
}

function renderFlow(session: WalletSession, onSeeCommands?: () => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const ui = (value: WalletSession) => (
    <QueryClientProvider client={queryClient}>
      <WalletSessionContext.Provider value={value}>
        <Harness onSeeCommands={onSeeCommands} />
      </WalletSessionContext.Provider>
    </QueryClientProvider>
  );
  const view = render(ui(session));
  return { invalidate, rerender: (next: WalletSession) => view.rerender(ui(next)) };
}

function start(request: TradeRequest, options?: Parameters<TradeFlow['start']>[1]): boolean {
  let started = false;
  act(() => {
    started = flow.start(request, options);
  });
  return started;
}

const dialog = () => screen.getByRole('dialog');

/** jsdom has no IntersectionObserver; NumberTicker (motion's useInView) needs one. */
class NoopIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

beforeEach(() => {
  toast.success.mockReset();
  toast.error.mockReset();
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver);
  stubLiquidGlass();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TradeDialog', () => {
  it('shows the stock logo with issuer badges on the amount step, the order and the coin', async () => {
    stubImageLoading();
    const user = userEvent.setup();
    stubFetch({ '/api/commands/prepare': { status: 200, body: { data: prepared() } } });
    renderFlow(signedIn());
    const logoOf = (root: Element | null | undefined) =>
      root?.querySelector('[data-slot="asset-logo"]') as HTMLElement | null;
    const badgeOf = (root: Element | null | undefined) =>
      logoOf(root)?.querySelector('[data-slot="asset-logo-badge"] img')?.getAttribute('src');

    start({ kind: 'command', command: buyCommand });
    const heading = within(dialog()).getByRole('heading', { name: 'How much to spend?' });
    // Decorative before the title; the label above names the asset.
    const headerLogo = logoOf(heading.parentElement);
    expect(headerLogo?.getAttribute('aria-hidden')).toBe('true');
    expect(headerLogo?.querySelector('img')?.getAttribute('src')).toBe(buyCommand.assetImage);
    await waitFor(() => expect(badgeOf(heading.parentElement)).toBe(issuerLogo('xstocks')));

    await user.click(screen.getByRole('button', { name: 'Review order' }));
    await screen.findByRole('heading', { name: 'Buy SPYX' });

    // The flat coin (jsdom has no WebGL) shows the logo under the coin's one accessible name.
    const coin = within(dialog()).getByRole('img', { name: 'SPYX token coin' });
    expect(coin.querySelector('img')?.getAttribute('src')).toBe(buyCommand.assetImage);
    // The chosen token and each alternative carry their own issuer's badge.
    await waitFor(() =>
      expect(badgeOf(screen.getByText('0.042087 SPYX'))).toBe(issuerLogo('xstocks')),
    );
    const alternatives = within(dialog()).getAllByRole('listitem');
    const ondo = alternatives.find((item) => item.textContent?.startsWith('SPYON'));
    await waitFor(() => expect(badgeOf(ondo)).toBe(issuerLogo('ondo')));
    const noIssuer = alternatives.find((item) => item.textContent?.startsWith('SPYB'));
    expect(logoOf(noIssuer)?.querySelector('[data-slot="asset-logo-badge"]')).toBeNull();
  });

  it('buys from a command: amount, prepare, confirm, sign only, execute', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared() } },
      '/api/swap/execute': {
        status: 200,
        body: { data: { status: 'Success', signature: 'SiG1111111111111111111111111111' } },
      },
    });
    const session = signedIn();
    const { invalidate } = renderFlow(session);

    start({ kind: 'command', command: buyCommand });
    expect(within(dialog()).getByRole('heading', { name: 'How much to spend?' })).toBeTruthy();
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    expect(input.value).toBe('20');

    await user.clear(input);
    await user.type(input, '25');
    await user.click(screen.getByRole('button', { name: 'Review order' }));

    expect(await screen.findByRole('heading', { name: 'Buy SPYX' })).toBeTruthy();
    expect(calls[0]).toEqual({
      url: '/api/commands/prepare',
      body: { commandId: buyCommand.id, amount: '25', taker: TAKER },
    });

    // The order, from decimal strings only.
    expect(screen.getByText('25 USDC')).toBeTruthy();
    // The chrome coin is interactive here (its flat fallback in jsdom), named for screen readers.
    const slot = dialog().querySelector('[data-slot="token-coin"][data-symbol="SPYX"]');
    expect(slot?.getAttribute('aria-hidden')).toBeNull();
    expect(within(dialog()).getByRole('img', { name: 'SPYX token coin' })).toBeTruthy();
    expect(screen.getByText('0.042087 SPYX')).toBeTruthy();
    expect(screen.getByText(prepared().explanation!)).toBeTruthy();
    expect(screen.getByText('0.041912 SPYON · SPYX gives 0.4% more')).toBeTruthy();
    expect(screen.getByText('No order could be built')).toBeTruthy();
    expect(screen.getByText('0 SOL Gasless')).toBeTruthy();
    expect(screen.getByText('Fee 0.10%')).toBeTruthy();
    expect(screen.getByText(/^Price held for /)).toBeTruthy();
    expect(screen.getByText('OK to trade.')).toBeTruthy();
    expect(screen.getByText(/The issuer can move or burn this token/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Confirm and sign' }));

    expect(await screen.findByRole('heading', { name: 'Order filled' })).toBeTruthy();
    // In the success state the coin is decoration only.
    expect(
      dialog()
        .querySelector('[data-slot="token-coin"][data-symbol="SPYX"]')
        ?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(screen.getByText('Confirmed on Solana')).toBeTruthy();
    // Signed the exact bytes of the BFF transaction with the order's wallet.
    expect(session.signTransaction).toHaveBeenCalledTimes(1);
    expect(session.signTransaction).toHaveBeenCalledWith(UNSIGNED, TAKER);
    expect(calls[1]).toEqual({
      url: '/api/swap/execute',
      body: { signedTransaction: SIGNED_B64, requestId: 'req-1', taker: TAKER },
    });
    expect(toast.success).toHaveBeenCalledWith('Bought about 0.042087 SPYX', expect.anything());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['wallet', TAKER] });
    expect(screen.getByRole('link', { name: /on Solscan/ }).getAttribute('href')).toBe(
      'https://solscan.io/tx/SiG1111111111111111111111111111',
    );
  });

  it('lights the dialog with decorative layers and puts the order action in glass', async () => {
    const user = userEvent.setup();
    stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared() } },
      '/api/swap/execute': {
        status: 200,
        body: { data: { status: 'Success', signature: 'SiG1111111111111111111111111111' } },
      },
    });
    renderFlow(signedIn());

    start({ kind: 'command', command: buyCommand });
    const backdrop = dialog().querySelector('[data-slot="trade-backdrop"]')!;
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop.className).toContain('pointer-events-none');

    // Quick amounts on the amount step feed the same validated field.
    const quick = within(dialog()).getByRole('group', { name: 'Quick amounts' });
    await user.click(within(quick).getByRole('button', { name: '$50' }));
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('50');
    await user.click(screen.getByRole('button', { name: 'Review order' }));

    const confirm = await screen.findByRole('button', { name: 'Confirm and sign' });
    const glass = confirm.closest<HTMLElement>('[data-slot="glass-control"]')!;
    expect(glass.dataset.tone).toBe('bright');
    expect(glass.className).toContain('has-focus-visible:outline-2');
    expect(screen.getByText('0 SOL Gasless').closest('[data-slot="glass-control"]')).not.toBeNull();

    await user.click(confirm);
    expect(await screen.findByRole('heading', { name: 'Order filled' })).toBeTruthy();
    const glint = dialog().querySelector('[data-slot="token-coin-glint"]')!;
    expect(glint.getAttribute('aria-hidden')).toBe('true');
  });

  it('validates the amount like the BFF and warns under $10', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({});
    renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand });
    const input = screen.getByLabelText('Amount');

    await user.clear(input);
    await user.type(input, '5');
    expect(screen.getByText('Gas-free trades need about $10 or more.')).toBeTruthy();

    await user.clear(input);
    await user.type(input, '1.1234567');
    await user.click(screen.getByRole('button', { name: 'Review order' }));
    expect(await screen.findByText('USDC has at most 6 decimal places.')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('sells half of a position straight from the command', async () => {
    const calls = stubFetch({
      '/api/commands/prepare': {
        status: 200,
        body: {
          data: prepared({
            commandId: sellCommand.id,
            inAmount: '50000000',
            outAmount: '297000000',
            gasless: false,
            chosen: {
              mint: X,
              symbol: 'SPYX',
              issuerId: 'xstocks',
              shares: '0.5',
              outAmount: '297000000',
            },
            alternatives: [],
            explanation: null,
          }),
        },
      },
    });
    renderFlow(signedIn());
    start({ kind: 'command', command: sellCommand });

    expect(await screen.findByRole('heading', { name: 'Sell half of your SPYX' })).toBeTruthy();
    expect(calls[0]?.body).toEqual({ commandId: sellCommand.id, taker: TAKER });
    expect(screen.getByText('0.5 SPYX')).toBeTruthy();
    expect(screen.getByText('297 USDC')).toBeTruthy();
    expect(screen.queryByText('0 SOL Gasless')).toBeNull();
    expect(screen.getByText('Network fee paid in SOL')).toBeTruthy();
  });

  it('buys a token picked in the asset sheet through the swap quote route', async () => {
    // The swap quote body: the prepare body without its command fields.
    const quote: Partial<CommandPrepareData> = prepared();
    delete quote.commandId;
    delete quote.chosen;
    delete quote.alternatives;
    delete quote.explanation;
    const calls = stubFetch({ '/api/swap/quote': { status: 200, body: { data: quote } } });
    renderFlow(signedIn());
    start(
      {
        kind: 'asset',
        assetId: 'sp500-tokenized-etf',
        assetName: 'S&P 500 ETF',
        assetImage: null,
        token: { mint: O, symbol: 'SPYON', issuerId: 'ondo-tokenized-assets' },
      },
      { amount: '25', review: true },
    );

    expect(await screen.findByRole('heading', { name: 'Buy SPYON' })).toBeTruthy();
    expect(calls[0]).toEqual({
      url: '/api/swap/quote',
      body: {
        issuer: 'ondo-tokenized-assets',
        side: 'buy',
        rwaMint: O,
        amount: '25',
        taker: TAKER,
      },
    });
    // 4208754 raw with 8 decimals and multiplier 1.
    expect(screen.getByText('0.042087 SPYON')).toBeTruthy();
    expect(screen.queryByText('Also compared')).toBeNull();
  });

  it('sells a chosen amount of a holding through the swap quote route', async () => {
    const user = userEvent.setup();
    // Selling 0.5 SPYX (8 decimals) for 297 USDC.
    const quote: Partial<CommandPrepareData> = prepared({
      inAmount: '50000000',
      outAmount: '297000000',
      gasless: false,
    });
    delete quote.commandId;
    delete quote.chosen;
    delete quote.alternatives;
    delete quote.explanation;
    const calls = stubFetch({ '/api/swap/quote': { status: 200, body: { data: quote } } });
    renderFlow(signedIn());
    start({
      kind: 'asset',
      side: 'sell',
      balance: '2',
      // 2 shares that cost $1,000: selling 0.5 for $297 against a $250 cost.
      costBasisUsd: 1000,
      assetId: 'sp500-tokenized-etf',
      assetName: 'S&P 500 ETF',
      assetImage: null,
      token: { mint: X, symbol: 'SPYX', issuerId: 'xstocks' },
    });

    expect(await screen.findByRole('heading', { name: 'How much to sell?' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '25%' }));
    expect((screen.getByLabelText('Amount to sell') as HTMLInputElement).value).toBe('0.5');
    await user.click(screen.getByRole('button', { name: 'Review order' }));

    expect(await screen.findByRole('heading', { name: 'Sell SPYX' })).toBeTruthy();
    expect(calls[0]).toEqual({
      url: '/api/swap/quote',
      body: { issuer: 'xstocks', side: 'sell', rwaMint: X, amount: '0.5', taker: TAKER },
    });
    expect(screen.getByText('0.5 SPYX')).toBeTruthy();
    expect(screen.getByText('297 USDC')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change amount' })).toBeTruthy();
    expect(screen.getByTestId('sell-pnl').textContent).toBe('+$47.00 (+18.8%)');
  });

  it('does not let a holding sell exceed the balance', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({});
    renderFlow(signedIn());
    start({
      kind: 'asset',
      side: 'sell',
      balance: '2',
      assetId: 'sp500-tokenized-etf',
      assetName: 'S&P 500 ETF',
      assetImage: null,
      token: { mint: X, symbol: 'SPYX', issuerId: 'xstocks' },
    });

    await user.type(await screen.findByLabelText('Amount to sell'), '3');
    await user.click(screen.getByRole('button', { name: 'Review order' }));
    expect(await screen.findByText('That is more than you hold.')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('explains a stale command and leads back to the feed', async () => {
    const user = userEvent.setup();
    const current = makeCommand({ title: 'Buy S&P 500 ETF 0.6% below the NYSE close of Dec 8' });
    stubFetch({
      '/api/commands/prepare': {
        status: 409,
        body: {
          error: {
            code: 'COMMAND_STALE',
            message: 'The market moved: this command no longer holds',
            details: { reason: 'TRIGGER_GONE', current, attribution: 'Powered by CoinGecko API' },
          },
        },
      },
    });
    const onSeeCommands = vi.fn();
    const session = signedIn();
    renderFlow(session, onSeeCommands);
    start({ kind: 'command', command: buyCommand }, { review: true });

    expect(await screen.findByRole('heading', { name: 'The price moved' })).toBeTruthy();
    expect(screen.getByText(current.title)).toBeTruthy();
    expect(session.signTransaction).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'See current commands' }));
    expect(onSeeCommands).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('expires the quote on time and gets a new one', async () => {
    const user = userEvent.setup();
    // Signable for about one second (Jupiter time minus the 2 s safety margin).
    const soon = String(Math.ceil((Date.now() + 3_200) / 1000));
    const calls = stubFetch({
      '/api/commands/prepare': [
        { status: 200, body: { data: prepared({ expireAt: soon }) } },
        { status: 200, body: { data: prepared({ requestId: 'req-2' }) } },
      ],
    });
    const session = signedIn();
    renderFlow(session);
    start({ kind: 'command', command: buyCommand }, { review: true });

    await screen.findByRole('button', { name: 'Confirm and sign' });
    expect(await screen.findByText('Quote expired', undefined, { timeout: 4_000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm and sign' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Get a new quote' }));
    expect(await screen.findByRole('button', { name: 'Confirm and sign' })).toBeTruthy();
    expect(calls).toHaveLength(2);
    expect(session.signTransaction).not.toHaveBeenCalled();
  });

  it('ignores a countdown that is already over on arrival (device clock off)', async () => {
    stubFetch({
      '/api/commands/prepare': {
        status: 200,
        body: { data: prepared({ expireAt: '1765294260' }) },
      },
    });
    renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand }, { review: true });

    expect(await screen.findByRole('button', { name: 'Confirm and sign' })).toBeTruthy();
    expect(screen.queryByText(/Price held for/)).toBeNull();
  });

  it('never asks to sign an order without a transaction, and offers a fix', async () => {
    const user = userEvent.setup();
    stubFetch({
      '/api/commands/prepare': {
        status: 422,
        body: {
          error: {
            code: 'ORDER_NOT_BUILDABLE',
            message: 'The amount is below the minimum for a gasless swap',
            details: { reason: 'BELOW_GASLESS_MINIMUM', code: 3 },
          },
        },
      },
    });
    const session = signedIn();
    renderFlow(session);
    start({ kind: 'command', command: buyCommand }, { amount: '5', review: true });

    expect(
      await screen.findByRole('heading', { name: 'Too small for a gas-free trade' }),
    ).toBeTruthy();
    expect(screen.getByText(/Try \$10 or more/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm and sign' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Change amount' }));
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('5');
    expect(session.signTransaction).not.toHaveBeenCalled();
  });

  it('treats a 200 answer without a transaction as not buildable', async () => {
    stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared({ transaction: '' }) } },
    });
    const session = signedIn();
    renderFlow(session);
    start({ kind: 'command', command: buyCommand }, { review: true });

    expect(await screen.findByRole('heading', { name: 'This trade cannot be built' })).toBeTruthy();
    expect(session.signTransaction).not.toHaveBeenCalled();
  });

  it.each([
    [451, 'GEO_BLOCKED', undefined, 'Not available in your region'],
    [409, 'TRADE_BLOCKED', { blockReason: 'MINT_PAUSED_BY_ISSUER' }, 'Trading is blocked'],
    [429, 'RATE_LIMITED', undefined, 'Too many requests'],
    [502, 'UPSTREAM_ERROR', undefined, 'The trading service did not answer'],
  ])('maps %s %s to plain language', async (status, code, details, title) => {
    stubFetch({
      '/api/commands/prepare': { status, body: { error: { code, message: 'x', details } } },
    });
    renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand }, { review: true });
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
  });

  it('goes back to the confirmation when the wallet declines, without executing', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared() } },
    });
    const session = signedIn({
      signTransaction: vi.fn(async () => {
        throw new Error('User rejected the request.');
      }),
    });
    renderFlow(session);
    start({ kind: 'command', command: buyCommand }, { review: true });

    await user.click(await screen.findByRole('button', { name: 'Confirm and sign' }));
    expect(await screen.findByText('Signature cancelled.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm and sign' })).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual(['/api/commands/prepare']);
  });

  it('disables the buttons while signing and cannot be closed', async () => {
    const user = userEvent.setup();
    stubFetch({ '/api/commands/prepare': { status: 200, body: { data: prepared() } } });
    let release!: (bytes: Uint8Array) => void;
    renderFlow(
      signedIn({
        signTransaction: () => new Promise<Uint8Array>((resolve) => (release = resolve)),
      }),
    );
    start({ kind: 'command', command: buyCommand }, { review: true });
    await user.click(await screen.findByRole('button', { name: 'Confirm and sign' }));

    const waiting = screen.getByRole('button', { name: 'Waiting for your wallet…' });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    act(() => flow.close());
    expect(screen.getByRole('dialog')).toBeTruthy();

    stubFetch({
      '/api/swap/execute': { status: 200, body: { data: { status: 'Success', signature: 's' } } },
    });
    await act(async () => release(SIGNED));
    expect(await screen.findByRole('heading', { name: 'Order filled' })).toBeTruthy();
  });

  it('reports a failed execution with a toast and offers a new quote', async () => {
    const user = userEvent.setup();
    stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared() } },
      '/api/swap/execute': {
        status: 200,
        body: {
          data: { status: 'Failed', code: -1, message: 'slippage exceeded', signature: null },
        },
      },
    });
    const { invalidate } = renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand }, { review: true });
    await user.click(await screen.findByRole('button', { name: 'Confirm and sign' }));

    expect(await screen.findByRole('heading', { name: 'Trade failed' })).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith('Trade failed', {
      description: 'Slippage exceeded. Nothing was traded.',
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Get a new quote' })).toBeTruthy();
  });

  it('links a trade that was sent but not confirmed, without offering a retry', async () => {
    const user = userEvent.setup();
    stubFetch({
      '/api/commands/prepare': { status: 200, body: { data: prepared() } },
      '/api/swap/execute': {
        status: 502,
        body: {
          error: {
            code: 'UPSTREAM_ERROR',
            message: 'jupiter request failed',
            details: { signature: 'MaybeLanded111', code: null },
          },
        },
      },
    });
    const { invalidate } = renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand }, { review: true });
    await user.click(await screen.findByRole('button', { name: 'Confirm and sign' }));

    expect(await screen.findByRole('heading', { name: 'Sent, but not confirmed' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /on Solscan/ }).getAttribute('href')).toContain(
      'MaybeLanded111',
    );
    expect(screen.queryByRole('button', { name: /Try again|Get a new quote/ })).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['wallet', TAKER] });
  });

  it('signs in first, then continues the flow', async () => {
    stubFetch({});
    const login = vi.fn(async () => {});
    const signedOut: WalletSession = { ...signedIn(), status: 'signed-out', address: null, login };
    const { rerender } = renderFlow(signedOut);

    expect(start({ kind: 'command', command: buyCommand })).toBe(true);
    expect(login).toHaveBeenCalledTimes(1);
    // The dialog stays closed while Privy's login modal is open.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(flow.state.status).toBe('login');

    rerender(signedIn());
    expect(await screen.findByRole('heading', { name: 'How much to spend?' })).toBeTruthy();
  });

  it('drops the flow when the user leaves the login', async () => {
    const login = vi.fn(() => Promise.reject(new Error('cancelled')));
    renderFlow({ ...signedIn(), status: 'signed-out', address: null, login });
    start({ kind: 'command', command: sellCommand });
    await waitFor(() => expect(flow.state.status).toBe('idle'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does nothing without wallets, so the caller can show the preview', () => {
    renderFlow(UNAVAILABLE_WALLET_SESSION);
    expect(start({ kind: 'command', command: buyCommand })).toBe(false);
    expect(flow.state.status).toBe('idle');
  });

  it('ignores a late answer for a closed flow', async () => {
    let answer!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
    );
    renderFlow(signedIn());
    start({ kind: 'command', command: buyCommand }, { review: true });
    expect(await screen.findByRole('button', { name: 'Preparing…' })).toBeTruthy();

    act(() => flow.close());
    await act(async () =>
      answer(new Response(JSON.stringify({ data: prepared() }), { status: 200 })),
    );
    expect(flow.state.status).toBe('idle');
  });
});

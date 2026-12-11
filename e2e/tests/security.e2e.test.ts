/**
 * Cross-cutting invariants from AGENTS.md: keys stay on the server and each key only goes to its
 * own upstream. Every BFF response in the suite is also checked for leaked keys by `bff()`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { RecordedRequest } from '../support/client';
import { bff, freshAddress, mock } from '../support/client';
import { DUMMY_SECRETS } from '../support/env';
import { RWA, TRADER, XSTOCK_MINT, catalog, solana } from '../support/fixtures';

/** Requests the BFF made (`mock.requests` leaves out direct probes from the sanity tests). */
function bffRequests(): Promise<RecordedRequest[]> {
  return mock.requests();
}

describe('API keys', () => {
  // Calls that reach every upstream even on a warm BFF cache (fresh wallet, uncached error paths,
  // quotes and safety are never cached), so this file does not depend on the others.
  beforeAll(async () => {
    const paths = [
      `/api/rwa/assets/${RWA.upstreamError}`,
      `/api/rwa/assets/${RWA.rateLimited}/tickers`,
      `/api/reference-price/${catalog.referencePrice.upstreamError}`,
      `/api/actions/rwa/${RWA.upstreamError}?mint=${XSTOCK_MINT}`,
      `/api/rwa/wallets/${freshAddress()}/balances`,
      `/api/rwa/wallets/${freshAddress()}/pnl`,
      `/api/rwa/tokens/${XSTOCK_MINT}/info`,
      `/api/rwa/tokens/${XSTOCK_MINT}/safety`,
    ];
    // bff() fails on a leak; error paths are the most likely to echo upstream text.
    for (const path of paths) await bff(path);
    const quote = await bff('/api/swap/quote', {
      body: { issuer: 'xstocks', side: 'buy', rwaMint: XSTOCK_MINT, amount: '25', taker: TRADER },
    });
    expect(quote.status).toBe(200);
    const execute = await bff('/api/swap/execute', {
      body: { signedTransaction: solana.swapTransactionBase64, requestId: 'sec', taker: TRADER },
    });
    expect(execute.status).toBe(200);
  });

  it('never appear in any BFF response, including upstream error paths', async () => {
    for (const path of [
      `/api/rwa/assets/${RWA.upstreamError}`,
      `/api/reference-price/${catalog.referencePrice.upstreamError}`,
      `/api/actions/rwa/${RWA.upstreamError}?mint=${XSTOCK_MINT}`,
    ]) {
      const response = await bff(path);
      expect(response.status).toBe(502);
    }
  });

  it('each go only to their own upstream, in headers and never in URLs', async () => {
    const requests = await bffRequests();
    const byUpstream = (name: RecordedRequest['upstream']) =>
      requests.filter((r) => r.upstream === name);
    expect(byUpstream('coingecko').length).toBeGreaterThan(0);
    expect(byUpstream('jupiter').length).toBeGreaterThan(0);
    expect(byUpstream('marketstack').length).toBeGreaterThan(0);
    expect(byUpstream('solana').length).toBeGreaterThan(0);
    // The BFF has no Finnhub key in this stack, so it reads closes from Marketstack only.
    expect(byUpstream('finnhub')).toEqual([]);

    const owner = {
      coingecko: DUMMY_SECRETS.coingecko,
      jupiter: DUMMY_SECRETS.jupiter,
      marketstack: DUMMY_SECRETS.marketstack,
    } as const;

    for (const request of requests) {
      expect(request.upstream, `unexpected request to ${request.url}`).not.toBe('unknown');
      for (const secret of Object.values(DUMMY_SECRETS)) {
        const isOwn = owner[request.upstream as keyof typeof owner] === secret;
        // Marketstack only accepts its key as the access_key query parameter, so that one key
        // is in its own URLs, and only there; the adapter never logs URLs.
        const allowedInUrl = isOwn && request.upstream === 'marketstack';
        const urlWithoutAllowedKey = allowedInUrl
          ? request.url.replace(`access_key=${secret}`, 'access_key=')
          : request.url;
        expect(urlWithoutAllowedKey, `key in URL of ${request.upstream}`).not.toContain(secret);
        if (!isOwn) {
          expect(
            JSON.stringify(request.headers),
            `a foreign key was sent to ${request.upstream}`,
          ).not.toContain(secret);
        }
      }
    }
    for (const request of byUpstream('coingecko')) {
      expect(request.headers['x-cg-pro-api-key']).toBe(DUMMY_SECRETS.coingecko);
    }
    for (const request of byUpstream('marketstack')) {
      expect(request.query.access_key).toBe(DUMMY_SECRETS.marketstack);
    }
  });

  it('every CoinGecko wallet request used networks=solana', async () => {
    const walletCalls = (await bffRequests()).filter(
      (r) => r.upstream === 'coingecko' && r.path.startsWith('/onchain/wallets/'),
    );
    expect(walletCalls.length).toBeGreaterThan(0);
    for (const call of walletCalls) expect(call.query.networks).toBe('solana');
  });
});

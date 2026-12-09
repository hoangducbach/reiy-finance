/**
 * Mock upstream server for the e2e suite: CoinGecko, Jupiter, Marketstack, Finnhub and Solana RPC
 * behind one
 * port, plus a control API the tests use to inspect what the BFF sent.
 *
 *   node e2e/mock-upstream/server.mjs            # listens on MOCK_PORT (default 4010)
 *
 * Routes:
 *   /coingecko/api/v3/...   CoinGecko Pro API (x-cg-pro-api-key required)
 *   /jupiter/swap/v2/...    Jupiter Swap API V2 (/order, /execute)
 *   /marketstack/v2/eod/latest  Marketstack end-of-day closes (access_key required)
 *   /finnhub/api/v1/quote   Finnhub quote (X-Finnhub-Token required)
 *   POST /solana            Solana JSON-RPC
 *   GET  /__requests        recorded upstream requests (?since=<seq>&upstream=<name>)
 *   POST /__reset           clears the recorded requests
 *   POST /__prices          sets an onchain token price: { mint, priceUsd } (null restores it)
 *   GET  /__health          liveness
 *
 * Plain Node, no dependencies, so it runs from a stock node image.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { handleCoinGecko, setOnchainPrice } from './coingecko.mjs';
import { handleFinnhub } from './finnhub.mjs';
import { HttpError, queryToObject, readBody, sendJson, tryParseJson } from './http.mjs';
import { handleJupiter } from './jupiter.mjs';
import { handleMarketstack } from './marketstack.mjs';
import { handleSolanaRpc, rpcMethodsOf } from './solana-rpc.mjs';

/**
 * Headers worth asserting on (auth headers carry the dummy e2e keys only). `x-e2e-probe` marks
 * requests the tests send to the mock directly, so audits of what the BFF sent can skip them.
 */
const RECORDED_HEADERS = [
  'accept',
  'authorization',
  'content-type',
  'x-api-key',
  'x-cg-demo-api-key',
  'x-cg-pro-api-key',
  'x-e2e-probe',
  'x-finnhub-token',
];

const UPSTREAMS = [
  { name: 'coingecko', prefix: '/coingecko/api/v3', handle: handleCoinGecko },
  { name: 'jupiter', prefix: '/jupiter/swap/v2', handle: handleJupiter },
  { name: 'marketstack', prefix: '/marketstack/v2', handle: handleMarketstack },
  { name: 'finnhub', prefix: '/finnhub/api/v1', handle: handleFinnhub },
  { name: 'solana', prefix: '/solana', handle: handleSolanaRpc },
];

function matchUpstream(pathname) {
  return UPSTREAMS.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function createMockServer() {
  /** @type {Array<Record<string, unknown>>} */
  let requests = [];
  let seq = 0;

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://mock-upstream');
    const { pathname } = url;

    // Control API (not recorded).
    if (pathname === '/__health') return sendJson(res, 200, { status: 'ok' });
    if (pathname === '/__reset' && req.method === 'POST') {
      requests = [];
      return sendJson(res, 200, { status: 'reset', seq });
    }
    if (pathname === '/__prices' && req.method === 'POST') {
      const body = tryParseJson(await readBody(req));
      const price = body?.priceUsd;
      if (typeof body?.mint !== 'string' || (price !== null && typeof price !== 'string')) {
        return sendJson(res, 400, { error: 'expected { mint, priceUsd: string | null }' });
      }
      try {
        setOnchainPrice(body.mint, price);
      } catch (error) {
        if (error instanceof HttpError) return sendJson(res, error.status, error.body);
        throw error;
      }
      return sendJson(res, 200, { mint: body.mint, priceUsd: price });
    }
    if (pathname === '/__requests' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? '0');
      const upstream = url.searchParams.get('upstream');
      const selected = requests.filter(
        (entry) => entry.seq > since && (upstream === null || entry.upstream === upstream),
      );
      return sendJson(res, 200, { seq, requests: selected });
    }

    const rawBody = await readBody(req);
    const upstream = matchUpstream(pathname);
    const headers = {};
    for (const name of RECORDED_HEADERS) {
      if (req.headers[name] !== undefined) headers[name] = req.headers[name];
    }
    seq += 1;
    const entry = {
      seq,
      at: new Date().toISOString(),
      upstream: upstream?.name ?? 'unknown',
      method: req.method,
      path: upstream ? pathname.slice(upstream.prefix.length) : pathname,
      url: req.url,
      query: queryToObject(url.searchParams),
      headers,
      body: tryParseJson(rawBody) ?? (rawBody === '' ? null : rawBody),
    };
    if (upstream?.name === 'solana') entry.rpcMethods = rpcMethodsOf(entry.body);
    requests.push(entry);

    let status;
    let body;
    try {
      if (!upstream) throw new HttpError(404, { error: `e2e mock: no upstream for ${pathname}` });
      ({ status, body } = upstream.handle({
        method: req.method ?? 'GET',
        path: pathname.slice(upstream.prefix.length),
        searchParams: url.searchParams,
        headers: req.headers,
        rawBody,
      }));
    } catch (error) {
      if (!(error instanceof HttpError)) {
        console.error('[mock-upstream] handler crashed', error);
        status = 500;
        body = { error: 'e2e mock crashed' };
      } else {
        ({ status, body } = error);
      }
    }
    entry.status = status;
    sendJson(res, status, body);
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error('[mock-upstream] request failed', error);
      if (!res.headersSent) sendJson(res, 500, { error: 'e2e mock failed' });
      else res.end();
    });
  });
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.MOCK_PORT ?? '4010');
  const server = createMockServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`[mock-upstream] listening on :${port}`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

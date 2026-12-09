import { describe, expect, it, vi } from 'vitest';
import { BffError, fetchJson, fetchJsonEnvelope, isBffError } from './api';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

function fakeFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () => (typeof response === 'function' ? response() : response));
}

async function catchError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}

describe('fetchJson', () => {
  it('returns data from a success body', async () => {
    const fetch = fakeFetch(jsonResponse({ data: { status: 'ok' } }));

    await expect(fetchJson<{ status: string }>('/api/health', { fetch })).resolves.toEqual({
      status: 'ok',
    });
  });

  it('sends JSON bodies with the JSON content type', async () => {
    const fetch = fakeFetch(jsonResponse({ data: null }));

    await fetchJson('/api/swap/quote', { method: 'POST', json: { amount: '20' }, fetch });

    const [path, init] = fetch.mock.calls[0]!;
    expect(path).toBe('/api/swap/quote');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"amount":"20"}');
    const headers = new Headers(init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Accept')).toBe('application/json');
  });

  it('keeps the CoinGecko attribution in the envelope', async () => {
    const fetch = fakeFetch(jsonResponse({ data: [1], attribution: 'Powered by CoinGecko API' }));

    await expect(fetchJsonEnvelope('/api/rwa/tokens/x/holders', { fetch })).resolves.toEqual({
      data: [1],
      attribution: 'Powered by CoinGecko API',
    });
  });

  it('turns a BFF error body into a typed BffError', async () => {
    const fetch = fakeFetch(
      jsonResponse(
        {
          error: {
            code: 'TRADE_BLOCKED',
            message: 'Mint is paused',
            details: { blockReason: 'PAUSED' },
          },
        },
        { status: 409 },
      ),
    );

    const error = await catchError(fetchJson('/api/swap/quote', { fetch }));

    expect(error).toBeInstanceOf(BffError);
    expect(error).toMatchObject({
      name: 'BffError',
      status: 409,
      code: 'TRADE_BLOCKED',
      message: 'Mint is paused',
      details: { blockReason: 'PAUSED' },
    });
    expect(isBffError(error, 'TRADE_BLOCKED')).toBe(true);
    expect(isBffError(error, 'GEO_BLOCKED')).toBe(false);
  });

  it('recognizes COMMAND_STALE', async () => {
    const fetch = fakeFetch(
      jsonResponse(
        { error: { code: 'COMMAND_STALE', message: 'stale', details: { reason: 'x' } } },
        { status: 409 },
      ),
    );

    await expect(fetchJson('/api/commands/prepare', { fetch })).rejects.toMatchObject({
      code: 'COMMAND_STALE',
    });
  });

  it('falls back to a code from the status when the error code is unknown', async () => {
    const fetch = fakeFetch(
      jsonResponse({ error: { code: 'SOMETHING_NEW', message: 'nope' } }, { status: 451 }),
    );

    await expect(fetchJson('/api/swap/quote', { fetch })).rejects.toMatchObject({
      status: 451,
      code: 'GEO_BLOCKED',
      message: 'nope',
    });
  });

  it('maps a non-JSON error page by status', async () => {
    const fetch = fakeFetch(
      new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }),
    );

    await expect(fetchJson('/api/rwa/screener', { fetch })).rejects.toMatchObject({
      status: 502,
      code: 'UPSTREAM_ERROR',
      message: '502 Bad Gateway',
    });
  });

  it('reports a non-JSON success body as INVALID_RESPONSE', async () => {
    const fetch = fakeFetch(new Response('hello', { status: 200 }));

    await expect(fetchJson('/api/health', { fetch })).rejects.toMatchObject({
      status: 200,
      code: 'INVALID_RESPONSE',
    });
  });

  it('reports a JSON success body without data as INVALID_RESPONSE', async () => {
    const fetch = fakeFetch(jsonResponse({ status: 'ok' }));

    await expect(fetchJson('/api/health', { fetch })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('wraps network failures as NETWORK_ERROR with status 0', async () => {
    const cause = new TypeError('Failed to fetch');
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw cause;
    });

    const error = await catchError(fetchJson('/api/health', { fetch }));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', cause });
  });

  it('passes the AbortSignal and rethrows aborts untouched', async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          );
        }),
    );

    const pending = catchError(fetchJson('/api/health', { fetch, signal: controller.signal }));
    controller.abort();
    const error = await pending;

    expect(fetch.mock.calls[0]![1]?.signal).toBe(controller.signal);
    expect(error).not.toBeInstanceOf(BffError);
    expect(error).toMatchObject({ name: 'AbortError' });
  });

  it('refuses paths outside the BFF', async () => {
    const fetch = fakeFetch(jsonResponse({ data: null }));

    await expect(fetchJson('https://api.jup.ag/swap/v2/order', { fetch })).rejects.toThrow(
      TypeError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});

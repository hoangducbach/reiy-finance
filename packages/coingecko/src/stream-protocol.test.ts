import { describe, expect, it } from 'vitest';
import {
  buildStreamUrl,
  parseServerMessage,
  subscribeCommand,
  tokensCommand,
  unsubscribeCommand,
} from './stream-protocol.js';

const MINT = 'So11111111111111111111111111111111111111112';

describe('stream protocol', () => {
  it('builds the documented commands', () => {
    const identifier = '{"channel":"OnchainSimpleTokenPrice"}';
    expect(JSON.parse(subscribeCommand())).toEqual({ command: 'subscribe', identifier });
    expect(JSON.parse(unsubscribeCommand())).toEqual({ command: 'unsubscribe', identifier });
    expect(JSON.parse(tokensCommand('solana', [MINT], 'set_tokens'))).toEqual({
      command: 'message',
      identifier,
      data: `{"network_id:token_addresses":["solana:${MINT}"],"action":"set_tokens"}`,
    });
  });

  it('adds the key as a query param', () => {
    const url = new URL(buildStreamUrl('wss://stream.coingecko.com/v1', 'k'));
    expect(url.searchParams.get('x_cg_pro_api_key')).toBe('k');
  });

  it('accepts millisecond timestamps and JSON-string wrappers', () => {
    const inner = JSON.stringify({ c: 'G1', n: 'solana', ta: MINT, p: 1, t: 1_700_000_000_123 });
    expect(parseServerMessage(JSON.stringify({ message: inner }), () => 0)).toEqual({
      kind: 'price',
      update: { network: 'solana', tokenAddress: MINT, priceUsd: 1, ts: 1_700_000_000_123 },
    });
  });

  it('classifies control messages', () => {
    expect(parseServerMessage('{"type":"welcome"}')).toEqual({ kind: 'welcome' });
    expect(parseServerMessage('{"type":"ping","message":1}')).toEqual({ kind: 'ping' });
    expect(parseServerMessage('{"type":"disconnect","reason":"x"}')).toEqual({
      kind: 'disconnect',
      reason: 'x',
      reconnect: true,
    });
    expect(parseServerMessage('{"code":5000,"message":"Internal error"}')).toEqual({
      kind: 'error',
      message: 'Internal error',
      fatal: false,
    });
    expect(parseServerMessage('{"error":"Your plan does not include WebSocket"}')).toMatchObject({
      kind: 'error',
      fatal: true,
    });
  });
});

/** Frames captured from the live stream (2026-12-09) with a pro key. */
const LIVE_FRAMES = {
  established: '{"code":3000,"message":"Connection established","uuid":"WwBoyxLSdvgUmm_w5ekq1"}',
  welcome: '{"type":"welcome","sid":"WwBoyxLSdvgUmm_w5ekq1"}',
  confirm:
    '{"type":"confirm_subscription","identifier":"{\\"channel\\":\\"OnchainSimpleTokenPrice\\"}"}',
  tokenAck: `{"code":2000,"message":"Subscription successful for solana:${MINT}"}`,
  ping: '{"type":"ping","message":1796807989}',
  price:
    '{"c":"G1","m":121864023.19959554,"n":"solana","p":129.31225317412571,"pa":"49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6","pp":-3.8920852945552498,"r":2344667.0854,"t":1796807981,"ta":"Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh","tr":3963354.3207792854,"v":8746952.5612888}',
};

describe('stream protocol against live frames', () => {
  it('treats the connection banner as non-fatal and not an error', () => {
    expect(parseServerMessage(LIVE_FRAMES.established).kind).not.toBe('error');
  });

  it('classifies welcome, confirm, ping and the per-token ack', () => {
    expect(parseServerMessage(LIVE_FRAMES.welcome)).toEqual({ kind: 'welcome' });
    expect(parseServerMessage(LIVE_FRAMES.confirm)).toEqual({ kind: 'confirm_subscription' });
    expect(parseServerMessage(LIVE_FRAMES.ping)).toEqual({ kind: 'ping' });
    expect(parseServerMessage(LIVE_FRAMES.tokenAck)).toEqual({ kind: 'ignored' });
  });

  it('parses a bare price update with t in seconds and v as 24h volume', () => {
    expect(parseServerMessage(LIVE_FRAMES.price)).toEqual({
      kind: 'price',
      update: {
        network: 'solana',
        tokenAddress: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
        priceUsd: 129.31225317412571,
        change24hPct: -3.8920852945552498,
        marketCapUsd: 121864023.19959554,
        volume24hUsd: 8746952.5612888,
        ts: 1796807981000,
      },
    });
  });
});

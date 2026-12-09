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

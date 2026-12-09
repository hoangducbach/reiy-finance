import { COINGECKO_ATTRIBUTION } from '@reiy/coingecko';
import type { Command, CommandRemoval } from '@reiy/core';
import { ApiError } from '@/server/http';
import { isSolanaAddress } from '@/server/solana/address';
import type { HubGetter } from '@/server/streams/handlers';
import { createSseResponse } from '@/server/streams/sse';
import type { SseOptions, SseSink } from '@/server/streams/sse';
import type { CommandHub } from './hub';

export interface CommandSnapshotEvent {
  commands: Command[];
  attribution: typeof COINGECKO_ATTRIBUTION;
}

/** `wallet` is optional; when present it must be a base58 Solana address. */
export function parseWalletParam(value: string | null): string | null {
  if (value === null) return null;
  const wallet = value.trim();
  if (!isSolanaAddress(wallet)) {
    throw new ApiError(400, 'BAD_REQUEST', 'wallet must be a base58 Solana address');
  }
  return wallet;
}

/**
 * GET /api/stream/commands[?wallet=] → `snapshot` ({ commands, attribution }), then `upsert`
 * ({ command }) and `remove` ({ id, reason }). With a wallet the feed includes its holdings.
 */
export async function handleCommandStream(
  request: Request,
  getHub: HubGetter<Pick<CommandHub, 'subscribe'>>,
  options: SseOptions = {},
): Promise<Response> {
  const wallet = parseWalletParam(new URL(request.url).searchParams.get('wallet'));

  // Events that arrive before the stream is open are queued, so the snapshot is always first.
  let sink: SseSink | undefined;
  const queued: [string, unknown][] = [];
  const send = (event: string, data: unknown): void => {
    if (sink) sink.send(event, data);
    else queued.push([event, data]);
  };

  const subscription = await getHub().subscribe(
    {
      onUpsert: (command: Command) => send('upsert', { command }),
      onRemove: (removal: CommandRemoval) => send('remove', removal),
    },
    { wallet },
  );

  return createSseResponse(
    request.signal,
    (target) => {
      const snapshot: CommandSnapshotEvent = {
        commands: subscription.snapshot,
        attribution: COINGECKO_ATTRIBUTION,
      };
      target.send('snapshot', snapshot);
      for (const [event, data] of queued.splice(0)) target.send(event, data);
      sink = target;
      return () => subscription.unsubscribe();
    },
    options,
  );
}

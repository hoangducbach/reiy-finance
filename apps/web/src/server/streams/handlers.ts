import { COINGECKO_ATTRIBUTION, isSolanaAddress } from '@reiy/coingecko';
import { ApiError } from '@/server/http';
import type { PriceHub, PriceStatus, PriceTick } from '@/server/streams/prices';
import type { SafetyHub } from '@/server/streams/safety';
import { createSseResponse } from '@/server/streams/sse';
import type { SseOptions, SseSink } from '@/server/streams/sse';

/** Most mints one price stream may watch. */
export const MAX_STREAM_MINTS = 50;

/**
 * Hubs are passed as getters so request validation runs before the hub (and the server config
 * behind it) is touched.
 */
export type HubGetter<T> = () => T;

export interface PriceSnapshotEvent {
  attribution: typeof COINGECKO_ATTRIBUTION;
  status: PriceStatus;
  prices: PriceTick[];
}

/** `mints=a,b`: trimmed, deduplicated, 1..50 base58 addresses. */
export function parseStreamMints(value: string | null): string[] {
  const mints = [
    ...new Set(
      (value ?? '')
        .split(',')
        .map((mint) => mint.trim())
        .filter(Boolean),
    ),
  ];
  if (mints.length === 0 || mints.length > MAX_STREAM_MINTS) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      `mints must list 1 to ${MAX_STREAM_MINTS} comma-separated addresses`,
    );
  }
  const invalid = mints.filter((mint) => !isSolanaAddress(mint));
  if (invalid.length > 0) {
    throw new ApiError(400, 'BAD_REQUEST', 'mints must be base58 Solana addresses', {
      invalid,
    });
  }
  return mints;
}

/**
 * Holds events that arrive before the first event is written, so the snapshot always comes
 * first on the wire.
 */
function createOrderedSender() {
  let sink: SseSink | undefined;
  const queued: [string, unknown][] = [];
  return {
    send(event: string, data: unknown) {
      if (sink) sink.send(event, data);
      else queued.push([event, data]);
    },
    attach(target: SseSink, first: [string, unknown]) {
      target.send(...first);
      for (const item of queued.splice(0)) target.send(...item);
      sink = target;
    },
  };
}

/** GET /api/stream/prices?mints=a,b → `snapshot`, then `price` and `status` events. */
export async function handlePriceStream(
  request: Request,
  getHub: HubGetter<Pick<PriceHub, 'subscribe'>>,
  options: SseOptions = {},
): Promise<Response> {
  const mints = parseStreamMints(new URL(request.url).searchParams.get('mints'));
  const hub = getHub();

  return createSseResponse(
    request.signal,
    (sink) => {
      const sender = createOrderedSender();
      const subscription = hub.subscribe(mints, {
        onPrice: (tick) => sender.send('price', tick),
        onStatus: (status) => sender.send('status', status),
      });
      const snapshot: PriceSnapshotEvent = {
        attribution: COINGECKO_ATTRIBUTION,
        status: subscription.status,
        prices: subscription.snapshot,
      };
      sender.attach(sink, ['snapshot', snapshot]);
      return () => subscription.unsubscribe();
    },
    options,
  );
}

/** GET /api/stream/safety?mint=X → `safety` events (TokenSafetyReport), the first one at once. */
export async function handleSafetyStream(
  request: Request,
  getHub: HubGetter<Pick<SafetyHub, 'subscribe'>>,
  options: SseOptions = {},
): Promise<Response> {
  const mint = (new URL(request.url).searchParams.get('mint') ?? '').trim();
  if (!isSolanaAddress(mint)) {
    throw new ApiError(400, 'BAD_REQUEST', 'mint must be a base58 Solana address');
  }

  const sender = createOrderedSender();
  // Errors here (unknown mint, RPC failure) become JSON responses: nothing is streamed yet.
  const subscription = await getHub().subscribe(mint, (report) => sender.send('safety', report));

  return createSseResponse(
    request.signal,
    (sink) => {
      sender.attach(sink, ['safety', subscription.snapshot]);
      return () => subscription.unsubscribe();
    },
    options,
  );
}

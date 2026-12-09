import { COINGECKO_WS_DEFAULT_URL, createOnchainPriceStream } from '@reiy/coingecko';
import { Connection } from '@solana/web3.js';
import { getServerDeps } from '@/server/deps';
import { createPriceHub } from '@/server/streams/prices';
import type { PriceHub } from '@/server/streams/prices';
import { createSafetyHub } from '@/server/streams/safety';
import type { SafetyHub } from '@/server/streams/safety';

// Kept on globalThis so dev hot reloads reuse one upstream connection per process.
const PRICE_HUB = Symbol.for('reiy.streams.priceHub');
const SAFETY_HUB = Symbol.for('reiy.streams.safetyHub');

type HubStore = { [PRICE_HUB]?: PriceHub; [SAFETY_HUB]?: SafetyHub };
const store = globalThis as typeof globalThis & HubStore;

/** The process-wide price hub. The CoinGecko stream needs a pro key; demo keys use the fallback. */
export function getPriceHub(): PriceHub {
  const existing = store[PRICE_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const { apiKey, keyType, wsUrl } = deps.config.coingecko;
  const hub = createPriceHub({
    coingecko: deps.coingecko,
    now: deps.now,
    createStream:
      keyType === 'pro'
        ? () =>
            createOnchainPriceStream({
              apiKey,
              url: wsUrl ?? COINGECKO_WS_DEFAULT_URL,
              now: deps.now,
            })
        : null,
  });
  store[PRICE_HUB] = hub;
  return hub;
}

/**
 * The process-wide safety hub. With SOLANA_WS_URL set it uses its own Connection pointed at that
 * endpoint; otherwise web3.js derives the WebSocket URL from the shared HTTP connection.
 */
export function getSafetyHub(): SafetyHub {
  const existing = store[SAFETY_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const { rpcUrl, wsUrl } = deps.config.solana;
  const connection =
    wsUrl !== undefined
      ? new Connection(rpcUrl, { commitment: 'confirmed', wsEndpoint: wsUrl })
      : deps.solana;
  const hub = createSafetyHub({ connection, now: deps.now });
  store[SAFETY_HUB] = hub;
  return hub;
}

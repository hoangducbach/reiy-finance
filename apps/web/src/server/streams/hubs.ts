import { COINGECKO_WS_DEFAULT_URL, createOnchainPriceStream } from '@reiy/coingecko';
import { Connection } from '@solana/web3.js';
import { getServerDeps } from '@/server/deps';
import { createPriceHub } from '@/server/streams/prices';
import type { PriceHub } from '@/server/streams/prices';
import { createSafetyHub, guardSubscribeRetries } from '@/server/streams/safety';
import type { SafetyHub } from '@/server/streams/safety';

// Kept on globalThis so dev hot reloads reuse one upstream connection per process.
const PRICE_HUB = Symbol.for('reiy.streams.priceHub');
const SAFETY_HUB = Symbol.for('reiy.streams.safetyHub');
const DEVNET_SAFETY_HUB = Symbol.for('reiy.streams.devnetSafetyHub');

type HubStore = {
  [PRICE_HUB]?: PriceHub;
  [SAFETY_HUB]?: SafetyHub;
  [DEVNET_SAFETY_HUB]?: SafetyHub;
};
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
 * The process-wide mainnet safety hub. SOLANA_SAFETY_TRANSPORT picks how it reads mints:
 * `poll` (default) batches every watched mint into one `getMultipleAccountsInfo` per
 * SOLANA_SAFETY_POLL_MS on the shared HTTP connection, which fits a 15 requests/second plan.
 * `subscribe` opens one `accountSubscribe` per mint, on its own Connection when SOLANA_WS_URL is
 * set (else web3.js derives the WebSocket URL from the shared one); its retries are backed off
 * because web3.js re-sends a failed subscribe at once, forever.
 */
export function getSafetyHub(): SafetyHub {
  const existing = store[SAFETY_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const { rpcUrl, wsUrl, safetyTransport, safetyPollMs } = deps.config.solana;
  let hub: SafetyHub;
  if (safetyTransport === 'subscribe') {
    const connection =
      wsUrl !== undefined
        ? new Connection(rpcUrl, { commitment: 'confirmed', wsEndpoint: wsUrl })
        : deps.solana;
    guardSubscribeRetries(connection);
    hub = createSafetyHub({ transport: 'subscribe', connection, now: deps.now });
  } else {
    hub = createSafetyHub({
      transport: 'poll',
      connection: deps.solana,
      now: deps.now,
      ...(safetyPollMs !== undefined && { pollMs: safetyPollMs }),
    });
  }
  store[SAFETY_HUB] = hub;
  return hub;
}

/**
 * A second safety hub on a devnet Connection, for the hackathon demo mint only (DEMO_ASSET_MINT).
 * `null` when demo mode is off. Kept apart from the mainnet hub so a devnet mint is never read
 * on mainnet and the mainnet hub stays unchanged. Always `subscribe`, so a live pause shows at
 * once; it watches one mint and its failed subscribes are backed off.
 */
export function getDevnetSafetyHub(): SafetyHub | null {
  const existing = store[DEVNET_SAFETY_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const demo = deps.config.demo;
  if (demo === undefined) return null;
  const connection = new Connection(demo.devnetRpcUrl, {
    commitment: 'confirmed',
    ...(demo.devnetWsUrl !== undefined && { wsEndpoint: demo.devnetWsUrl }),
  });
  const log = (message: string) => console.warn(`[bff] devnet safety hub: ${message}`);
  guardSubscribeRetries(connection, { log });
  const hub = createSafetyHub({ transport: 'subscribe', connection, now: deps.now, log });
  store[DEVNET_SAFETY_HUB] = hub;
  return hub;
}

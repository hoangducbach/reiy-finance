import { inspectRwaMintSafety } from '@reiy/solana';
import { getServerDeps } from '@/server/deps';
import { getPriceHub, getSafetyHub } from '@/server/streams/hubs';
import { createCommandHub } from './hub';
import type { CommandHub } from './hub';

// Kept on globalThis so dev hot reloads reuse one hub (and its upstream subscriptions).
const COMMAND_HUB = Symbol.for('reiy.commands.hub');

type HubStore = { [COMMAND_HUB]?: CommandHub };
const store = globalThis as typeof globalThis & HubStore;

/** The process-wide command hub, on top of the shared price and safety hubs. */
export function getCommandHub(): CommandHub {
  const existing = store[COMMAND_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const hub = createCommandHub({
    coingecko: deps.coingecko,
    referencePrice: deps.referencePrice,
    priceHub: getPriceHub(),
    safetyHub: getSafetyHub(),
    inspectSafety: (mint) => inspectRwaMintSafety(deps.solana, mint, deps.now),
    now: deps.now,
  });
  store[COMMAND_HUB] = hub;
  return hub;
}

import { buyThresholdsFor } from '@reiy/core';
import { createDailyCloseHistory } from '@reiy/reference-price';
import { inspectRwaMintSafetyMany } from '@reiy/solana';
import { getServerDeps } from '@/server/deps';
import { getDevnetSafetyHub, getPriceHub, getSafetyHub } from '@/server/streams/hubs';
import { createPremiumHistoryLoader } from './history';
import { createCommandHub } from './hub';
import type { CommandHub } from './hub';

// Kept on globalThis so dev hot reloads reuse one hub (and its upstream subscriptions).
const COMMAND_HUB = Symbol.for('reiy.commands.hub');

type HubStore = { [COMMAND_HUB]?: CommandHub };
const store = globalThis as typeof globalThis & HubStore;

/**
 * The process-wide command hub, on top of the shared price and safety hubs. With DEMO_ASSET_MINT
 * set it also carries the devnet demo asset, watched by the devnet safety hub.
 */
export function getCommandHub(): CommandHub {
  const existing = store[COMMAND_HUB];
  if (existing) return existing;
  const deps = getServerDeps();
  const demo = deps.config.demo;
  const devnetSafetyHub = getDevnetSafetyHub();
  // Spec §8.6: only Marketstack serves daily NYSE closes; without it there is no confidence.
  const dailyCloses = createDailyCloseHistory({
    useCommercialFeed: deps.config.tradfi.useCommercialFeed,
    cache: deps.cache,
    marketstackBaseUrl: deps.config.tradfi.marketstackBaseUrl,
    historyEnabled: deps.config.tradfi.marketstackHistory,
    ...(deps.config.tradfi.marketstackApiKey !== undefined && {
      marketstackApiKey: deps.config.tradfi.marketstackApiKey,
    }),
  });
  const hub = createCommandHub({
    coingecko: deps.coingecko,
    referencePrice: deps.referencePrice,
    priceHub: getPriceHub(),
    safetyHub: getSafetyHub(),
    inspectSafetyMany: (mints) => inspectRwaMintSafetyMany(deps.solana, mints, deps.now),
    now: deps.now,
    buyThresholds: buyThresholdsFor(deps.config.commands?.buyEnterDiscountPct),
    ...(dailyCloses !== null && {
      premiumHistory: createPremiumHistoryLoader({
        coingecko: deps.coingecko,
        dailyCloses,
        now: deps.now,
      }),
    }),
    ...(demo !== undefined &&
      devnetSafetyHub !== null && {
        demo: {
          settings: {
            mint: demo.assetMint,
            priceUsd: demo.priceUsd,
            referenceUsd: demo.referenceUsd,
          },
          safetyHub: devnetSafetyHub,
        },
      }),
  });
  store[COMMAND_HUB] = hub;
  return hub;
}

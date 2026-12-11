# Judging guide

For hackathon reviewers and the AI agents that work for them. Each claim below names the code that
implements it, the tests that pin it, and a live check where one exists. Live app:
https://reiy.finance. Machine-readable summary: https://reiy.finance/llms.txt.

## Five-minute tour

1. Open https://reiy.finance. The Command Feed under the hero is live, pushed over SSE.
2. Open https://reiy.finance/app. Switch between Commands, Markets and Globe.
3. Pick a buy command. The review screen shows the chosen token, the shares after fees, the reason
   and the Token-2022 safety read. Signing needs a wallet with USDC; trades are real mainnet
   trades and are blocked from the United States.
4. Read the footer: the CoinGecko and GeckoTerminal attribution sits there, once per page.

## Claims and evidence

| Claim                                                       | Code                                                                                                                     | Tests                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Commands come from deterministic rules, not AI              | `packages/core/src/commands/triggers.ts` (`evaluateTrigger`), `feed.ts` (`evaluateCommandFeed`)                          | `triggers.test.ts`, `feed.test.ts`                                   |
| Buy and gap commands only outside the NYSE regular session  | `triggers.ts`, `packages/reference-price/src/market-session.ts`                                                          | `triggers.test.ts`, `market-session.test.ts`, `eod-schedule.test.ts` |
| Suggested size from DEX reserve (constant-product estimate) | `packages/core/src/commands/sizing.ts`                                                                                   | `sizing.test.ts`                                                     |
| Confidence from daily premium history (σ and percentile)    | `packages/core/src/commands/confidence.ts`, `apps/web/src/server/commands/history.ts`                                    | `confidence.test.ts`, `history.test.ts`                              |
| Best token = most shares for the same USDC                  | `packages/core/src/commands/quotes.ts` (`chooseBestQuote`), `apps/web/src/server/commands/prepare.ts`                    | `quotes.test.ts`, `prepare.test.ts`                                  |
| A picked command is re-checked before it is built           | `triggers.ts` (`isCommandStillValid`), `prepare.ts`                                                                      | `prepare.test.ts`, `e2e/tests/commands.e2e.test.ts`                  |
| Token-2022 safety guard before every trade                  | `packages/solana/src/decode.ts`, `safety.ts`, `inspect.ts`                                                               | `decode.test.ts`, `safety.test.ts`, `inspect.test.ts`                |
| Raw integer amounts, safe sell amount                       | `packages/core/src/amounts.ts` (`computeSafeSellRawAmount`)                                                              | `amounts.test.ts`                                                    |
| Gasless by default: no referral, no `slippageBps`           | `packages/jupiter/src/client.ts`, `apps/web/src/server/handlers/swap/quote.ts`                                           | `client.test.ts`, `quote.test.ts`                                    |
| Balance prechecks before the wallet is asked to sign        | `apps/web/src/server/handlers/swap/quote.ts`                                                                             | `quote.test.ts`, `e2e/tests/swap.e2e.test.ts`                        |
| Real-time data is pushed (SSE), never polled by the client  | `apps/web/src/server/streams/*`, `apps/web/src/server/commands/hub.ts`                                                   | `streams/*.test.ts`, `hub.test.ts`                                   |
| RPC rate limits never cause unbounded retries               | `packages/solana/src/inspect.ts` (learned batch size), `apps/web/src/server/streams/safety.ts` (`guardSubscribeRetries`) | `inspect.test.ts`, `safety.test.ts`                                  |
| Blinks only for mints of the listed CoinGecko RWA asset     | `apps/web/src/server/handlers/actions/rwa.ts`                                                                            | `rwa.test.ts`, `e2e/tests/actions.e2e.test.ts`                       |
| Shared links unfurl into a Blink and carry a per-stock card | `apps/web/src/features/share/*`, `apps/web/src/app/rwa/[assetId]/*`, `apps/web/src/server/share/*`                       | `links.test.ts`, `asset.test.ts`, `e2e/tests/share.e2e.test.ts`      |
| US geofence on trade routes (`451`)                         | `apps/web/src/server/geofence/geofence.ts`, `apps/web/src/middleware.ts`                                                 | `geofence.test.ts`, e2e                                              |
| API keys never reach the browser, logs or error bodies      | `apps/web/src/server/http.ts`, `packages/config`                                                                         | `http.test.ts`, `e2e/tests/security.e2e.test.ts`                     |
| CoinGecko attribution on every `/onchain/*` response        | BFF handlers (`attribution` field), `apps/web/src/components/coingecko-attribution.tsx`                                  | handler tests, e2e                                                   |

Test files sit next to the code they test. Run everything with `npm run check` (1,665 tests) and
`npm run test:e2e` (185 tests against mocked upstreams in Docker).

## Live checks

These read-only routes answer without a wallet. Trade routes answer `451` from the United States.

| Request                                                 | Shows                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| `GET https://reiy.finance/api/health`                   | The BFF is up                                                    |
| `GET https://reiy.finance/api/rwa/watchlist`            | 20 assets, their Solana tokens, prices, premiums, safety reports |
| `GET https://reiy.finance/api/stream/commands`          | SSE: `snapshot`, then `upsert` and `remove` events               |
| `GET https://reiy.finance/api/reference-price/NVDA`     | The NYSE close used as reference, with its date and source       |
| `GET https://reiy.finance/api/rwa/tokens/{mint}/safety` | The decoded Token-2022 safety report of one mint                 |
| `GET https://reiy.finance/rwa/nvidia`                   | A shared stock page: per-stock title and social card             |
| `GET https://reiy.finance/actions.json`                 | Solana Actions rules for Blinks                                  |

Example mint: NVDAx `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`.

## What is not claimed

- Commands are not investment advice and do not predict prices.
- The reference is the previous NYSE close, not a live US quote.
- Suggested size is an estimate from the pool reserve; the Jupiter quote is what the user signs.
- Confidence appears only when `MARKETSTACK_HISTORY=true` and at least 10 sessions of history
  exist.
- Open items are listed under "Needs live confirmation" in the
  [technical specification](technical-specification.md).

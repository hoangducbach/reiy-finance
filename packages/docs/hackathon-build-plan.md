# Hackathon Build Plan (CoinGecko Long Tail, Consumer Apps)

Deadline: **15 December 2026, 23:59 UTC** on Superteam Earn. Target: submit by **15 December,
12:00 UTC** to keep a buffer. Today: 9 December.

## Goal

A judge can open the public URL (or run it from the README), see the Command Feed update with the
market, pick "Buy NVIDIA below the NYSE close", sign in with email and buy $10–20 with 0 SOL, and
watch a buy command turn into a safety alert within about a second when the issuer pauses a
(devnet demo) mint.

Judging criteria (track brief): usefulness, CoinGecko data at work, execution (runs from the
README), Solana integration, design and a clear 3-minute demo.

## Demo script (3 minutes)

1. 0:00 Problem: "NVIDIA has four tokens on Solana. Which one do you buy, and what can the issuer
   do to your wallet?"
2. 0:25 The Command Feed: live, plain-language commands; one says NVIDIA is below the NYSE close.
3. 1:00 Pick it: Reiy quotes the tokens, picks the best one and explains why; email login, buy $20,
   0 SOL, real mainnet transaction.
4. 1:40 Live moment: a teammate pauses the devnet demo mint; the matching command turns into
   "paused by its issuer — trading is blocked" in about a second; unpause restores it.
5. 2:20 Share a command as a Blink and open it on dial.to.
6. 2:45 CoinGecko data used: RWA, onchain prices and pools, tickers depth, wallet, WebSocket.

## Plan by day

| Day    | Backend                                                                                                                                                  | Frontend                                                                                  | Done when                                                          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 9 Dec  | Command rules in `@reiy/core` (pure, tested). Blinks: refuse orders that need more than the user's signature (gasless/JupiterZ), link to the app instead | —                                                                                         | Rules unit-tested; Blink POST never returns a 2-signer transaction |
| 10 Dec | Command hub (watchlist, prices, references, safety) + `GET /api/stream/commands` + `POST /api/commands/prepare`; e2e cases                               | Providers (Query, Privy), root layout, `fetchJson`, `useEventSource`                      | Stream and prepare pass unit + e2e tests                           |
| 11 Dec | Devnet support for the safety stream (demo mint)                                                                                                         | Command Feed screen; asset sheet (tokens compared, safety panel in plain language)        | Feed renders live data locally                                     |
| 12 Dec | Fixes from integration                                                                                                                                   | Trade flow: prepare → confirm → sign (Privy) → execute → toast; portfolio summary         | A real $10 mainnet buy from the UI                                 |
| 13 Dec | Create the devnet demo mint (Pausable, Scaled UI) and a pause/unpause script                                                                             | Blink share button; landing (CSS chrome headline, no 3D); empty, loading and error states | Live pause demo works end to end                                   |
| 14 Dec | Deploy to Vercel with Upstash Redis, production env, smoke test                                                                                          | Accessibility and responsive pass (375–1440 px); README for judges                        | Public URL works; README run path tested                           |
| 15 Dec | Buffer                                                                                                                                                   | Record the 3-minute video; submit on Superteam Earn by 12:00 UTC                          | Submitted                                                          |

## Cut list (roadmap slide only)

- Interactive 3D chrome headline (React Three Fiber) — CSS chrome text instead.
- Yield on idle cash (USDY), borrowing against stocks (Kamino), weekly digest, full PnL page.
- `take_profit` commands unless day 12 finishes early.

## Needed from the team

| Item                                                                                                                                             | By     |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| Vercel project linked to the repo (root directory `apps/web`) with the Upstash Redis integration                                                 | 13 Dec |
| Environment keys on the `reiy-finance` environment: `COINGECKO_PRO_API_KEY`, `JUPITER_API_KEY`, `MARKETSTACK_API_KEY`, `SOLANA_RPC_URL` (Helius) | 10 Dec |
| Privy app (`NEXT_PUBLIC_PRIVY_APP_ID`), with email login and Solana embedded wallets enabled                                                     | 11 Dec |
| A funded mainnet test wallet (≈ $30 USDC) for the demo buy                                                                                       | 12 Dec |
| Devnet SOL for the demo mint authority                                                                                                           | 13 Dec |
| Video recording and the Superteam Earn submission                                                                                                | 15 Dec |

## Risks

| Risk                                                             | Mitigation                                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Many teams build "tokenized stocks app" (it is a suggested idea) | Win on the Command Feed, exact numbers, plain-language safety and the live pause moment |
| Jupiter gasless needs ≈ $10+ per trade from USDC-only wallets    | Demo with $20; the UI enforces a minimum                                                |
| CoinGecko price vs Scaled UI multiplier unclear                  | Confirm on day 10 with live data; show the multiplier next to the premium until then    |
| Marketstack free quota (100 requests/month)                      | One batched request per day for the watchlist                                           |
| Scope creep                                                      | The cut list above; anything unfinished by 13 Dec becomes a slide                       |

## Hosting decision

Vercel for the hackathon, with Upstash Redis (shared cache across function instances, which also
protects the Marketstack quota). SSE responses end at the function duration limit (300 s on Hobby,
up to 800 s on Pro) and `EventSource` reconnects to a fresh snapshot. The geofence relies on
Vercel's `x-vercel-ip-country` header. Each instance opens its own upstream WebSockets and keeps
its own Command Feed state; fine at demo scale. After the hackathon, move the streams to a
long-running Node service built from `apps/web/Dockerfile` if usage grows.

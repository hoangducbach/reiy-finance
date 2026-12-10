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

1. 0:00 Problem: "NVIDIA has several tokens on Solana. Which one do you buy, and what can the
   issuer do to your wallet?"
2. 0:25 The landing (`/`): chrome hero, then the live Command Feed; one command says a stock is
   below the NYSE close. "Open the deck" goes to the Command Deck (`/app`): the command on stage
   with its chart, price, gap vs close, liquidity and safety.
3. 1:00 Pick it: Reiy quotes the tokens, picks the one with the most shares after fees and
   explains why; email login, buy $20, 0 SOL, real mainnet transaction.
4. 1:40 Live moment: a teammate pauses the devnet demo mint; the matching command turns into
   "paused by its issuer — trading is blocked" in about a second; resume restores it.
5. 2:10 Markets and Globe modes: every watched stock with its gap vs close and safety, then the
   stocks pinned at their headquarters.
6. 2:25 Blink: open `/api/actions/rwa/{assetId}?mint={MINT}` in dial.to (there is no share
   button in the UI yet).
7. 2:45 CoinGecko data used: RWA markets, assets and charts, onchain token prices and DEX
   reserves, the WebSocket price stream, wallet balances and PnL.

## Plan by day

| Day    | Backend                                                                                                                                                  | Frontend                                                                                                            | Done when                                                          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 9 Dec  | Command rules in `@reiy/core` (pure, tested). Blinks: refuse orders that need more than the user's signature (gasless/JupiterZ), link to the app instead | —                                                                                                                   | Rules unit-tested; Blink POST never returns a 2-signer transaction |
| 10 Dec | Command hub (watchlist, prices, references, safety) + `GET /api/stream/commands` + `POST /api/commands/prepare`; e2e cases                               | Providers (Query, Privy), root layout, `fetchJson`, `useEventSource`                                                | Stream and prepare pass unit + e2e tests                           |
| 11 Dec | Devnet support for the safety stream (demo mint)                                                                                                         | Command Feed screen; asset sheet (tokens compared, safety panel in plain language)                                  | Feed renders live data locally                                     |
| 12 Dec | Fixes from integration                                                                                                                                   | Trade flow: prepare → confirm → sign (Privy) → execute → toast; portfolio summary                                   | A real $10 mainnet buy from the UI                                 |
| 13 Dec | Create the devnet demo mint (Pausable, Scaled UI) and a pause/unpause script                                                                             | Blink share button; 3D chrome hero and in-app token coins (R3F, lazy, 2D fallback); empty, loading and error states | Live pause demo works end to end                                   |
| 14 Dec | Deploy to Vercel with Upstash Redis, production env, smoke test                                                                                          | Accessibility and responsive pass (375–1440 px); README for judges                                                  | Public URL works; README run path tested                           |
| 15 Dec | Buffer                                                                                                                                                   | Record the 3-minute video; submit on Superteam Earn by 12:00 UTC                                                    | Submitted                                                          |

## Running the live pause demo

Demo step 4 uses a Token-2022 mint the team controls on **devnet**, shown as "Reiy Demo Stock
(devnet)" with the token `DEMOx`. It is always labelled as a devnet demo and can never be bought
(`POST /api/commands/prepare` answers `400`). Mainnet data is untouched.

1. Create the mint once, on the laptop that runs the demo (Node 22, from the repo root):

   ```bash
   node scripts/demo-mint.ts create
   ```

   It creates the authority keypair at `~/.config/reiy/demo-authority.json` (mode 600; override
   with `DEMO_AUTHORITY_KEYPAIR`, never inside the repo), funds it, creates a Token-2022 mint (6
   decimals, Pausable, Scaled UI Amount with multiplier 1), saves the address in
   `~/.config/reiy/demo-mint.json` and prints `DEMO_ASSET_MINT=<mint>`. Only this keypair can
   pause the mint: back it up, or run `create` again on another machine (new keypair, new mint).

   **Devnet SOL.** The public devnet RPC faucet answers `410 Gone` ("The RPC faucet is closed on
   this cluster") as of 9 December, so the airdrop step fails. Open https://faucet.solana.com,
   request devnet SOL for the authority address the script printed (sign in with GitHub for a
   higher limit), or send 0.5 SOL from any devnet wallet, then run `create` again. About 0.01 SOL
   covers the mint; each pause or resume costs 0.000005 SOL.

2. Add the printed line to `apps/web/.env.local` (and to the Vercel environment for the public
   URL), then restart the server:

   ```bash
   DEMO_ASSET_MINT=<mint>
   # Optional: SOLANA_DEVNET_RPC_URL (default https://api.devnet.solana.com),
   # SOLANA_DEVNET_WS_URL, DEMO_ASSET_PRICE_USD (99), DEMO_ASSET_REFERENCE_USD (100)
   ```

   The Command Feed now shows "Buy Reiy Demo Stock (devnet) 1.0% below the NYSE close of
   {date}, through DEMOx" first, above every market command.

3. On stage, from a second terminal:

   ```bash
   node scripts/demo-mint.ts pause    # feed: "DEMOx is paused by its issuer — trading is blocked"
   node scripts/demo-mint.ts resume   # feed: the buy command is back
   node scripts/demo-mint.ts status   # paused state and multiplier, read from devnet
   ```

   `pause` and `resume` print the signature and an explorer link. The alert arrives once the
   transaction is confirmed and the BFF's devnet `accountSubscribe` fires, plus the 250 ms feed
   debounce: about a second on a healthy devnet. On resume the buy command comes back at once and
   the alert leaves when its 10 s minimum display time ends.

4. Fallback if devnet is slow or down: run `status` before going on stage; if a pause takes more
   than a few seconds, say so and keep talking, the alert still arrives (the script waits for
   confirmation and the BFF keeps its subscription). If devnet is down, show the pause on the
   explorer link and the safety panel of a real mainnet token instead. A private devnet RPC
   (`SOLANA_DEVNET_RPC_URL`, for example a QuickNode devnet endpoint) is faster and steadier than
   the public one. Behind an HTTPS proxy, run the script with `NODE_USE_ENV_PROXY=1`.

## Cut list (roadmap slide only)

- Yield on idle cash (USDY), borrowing against stocks (Kamino), weekly digest, full PnL page.
- `take_profit` commands unless day 12 finishes early.

## Needed from the team

| Item                                                                                                                                                | By     |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Vercel project linked to the repo (root directory `apps/web`) with the Upstash Redis integration                                                    | 13 Dec |
| Environment keys on the `reiy-finance` environment: `COINGECKO_PRO_API_KEY`, `JUPITER_API_KEY`, `MARKETSTACK_API_KEY`, `SOLANA_RPC_URL` (QuickNode) | 10 Dec |
| Privy app (`NEXT_PUBLIC_PRIVY_APP_ID`), with email login and Solana embedded wallets enabled                                                        | 11 Dec |
| A funded mainnet test wallet (≈ $30 USDC) for the demo buy                                                                                          | 12 Dec |
| Devnet SOL for the demo mint authority                                                                                                              | 13 Dec |
| Video recording and the Superteam Earn submission                                                                                                   | 15 Dec |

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

Vercel project settings: root directory `apps/web`, Node.js 22.x (as in CI and the Docker image).
`apps/web/vercel.json` makes the install run `npm ci` at the monorepo root: installing inside
`apps/web` alone skips the root dev dependencies (TypeScript types for `vitest`, ESLint) that
`next build` needs for its type check.

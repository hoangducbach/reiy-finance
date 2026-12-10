# Reiy Finance

**Tokenized US stocks on Solana, told as plain-language commands: what to buy, through which
token, and whether the issuer can stop you. Gas-free, checked on-chain before every trade.**

Live: **https://reiy-finance.vercel.app** (landing with the live Command Feed) and
**https://reiy-finance.vercel.app/app** (the Command Deck: Commands, Markets and Globe modes).

Built for the CoinGecko × Superteam "Long Tail" hackathon, Consumer Apps track.

| Landing: chrome hero and the live Command Feed                                      | Command Deck: one command on stage, with its numbers                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![Landing page with the 3D chrome REIY wordmark](packages/docs/images/landing.webp) | ![Command Deck showing a buy-below-close command](packages/docs/images/deck.webp)     |
| **Globe: stocks pinned at their headquarters**                                      | **Asset sheet: two tokens compared, safety, then the buy**                            |
| ![Globe mode with headquarters pins](packages/docs/images/globe.webp)               | ![Asset sheet comparing SPYX and SPYON before a buy](packages/docs/images/trade.webp) |

Screenshots are from a local production build against the e2e mock upstreams (so logos show as
ticker initials and the numbers are fixtures), 1440 × 900 at 2× scale.

## Contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [CoinGecko data at work](#coingecko-data-at-work)
- [Solana integration](#solana-integration)
- [Architecture](#architecture)
- [Design](#design)
- [Run it locally](#run-it-locally)
- [Safety and honesty](#safety-and-honesty)
- [Repository map](#repository-map)

## The problem

NVIDIA alone has several tokens on Solana (xStocks NVDAx, Ondo NVDAon, ...). A newcomer has to
answer three questions before buying one:

1. **Is now a good price?** The token trades 24/7; the NYSE does not.
2. **Which token?** Prices, liquidity and fees differ by issuer.
3. **What can the issuer do to my wallet?** These are Token-2022 mints: issuers can pause them,
   rescale balances and move tokens through a permanent delegate.

Today the answers sit across a screener, a DEX, a block explorer and a broker app.

**Who it is for**

| User                                   | What Reiy gives them                                                       |
| -------------------------------------- | -------------------------------------------------------------------------- |
| Newcomers and retail outside the US    | One sentence per opportunity, email login, pay in USDC, no SOL needed      |
| Traders who already hold xStocks, Ondo | Live premium vs the NYSE close, best token per trade, issuer-control flags |

## How it works

### 1. The Command Feed

The home screen is a short feed (at most 5) of commands such as _"Buy S&P 500 ETF 1.0% below
the NYSE close of Dec 8, through SPYx"_. Commands come from **fixed, deterministic rules** over
measured data (no AI), and every number in the text comes from the same data snapshot.

| Command               | Enters when                                                                                                | Leaves when                        | Action              |
| --------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------- |
| `buy_below_reference` | NYSE is not in its regular session; best token ≥ 0.8% below the NYSE previous close, DEX reserve ≥ $25,000 | Discount < 0.5%, or the NYSE opens | Buy $20 (prefilled) |
| `off_hours_gap`       | NYSE is pre-market, after-hours or closed and the best token is ≥ 1.5% above the close                     | Premium < 1.0%, or the NYSE opens  | View                |
| `safety_alert`        | The safety guard blocks a watched token (paused, or multiplier window), in any session                     | Token unblocked                    | View (explains why) |
| `take_profit`         | With a wallet: unrealized PnL on a held token ≥ 5%, in any session                                         | PnL < 5%                           | Sell half           |

- **Buy commands only outside the NYSE regular session.** The reference is the previous close. During
  the regular session the stock trades live, so a gap to yesterday's close mostly means the stock
  moved today, not that the token is cheap. Buy and gap commands leave at the opening bell at
  once; discounts are buy commands and premiums are gap commands, so an asset never gets both.
- **Two signals on every buy** (spec §8.6), shown as tags such as _"Size ≤ $12,000 · impact
  <0.01% at $20"_ and _"Rare · 2.1σ"_:

  | Signal         | Formula                                                                                                      | Data                                                                                                                                             |
  | -------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Suggested size | `impact(x) = x / (R/2 + x)`; `maxSize = I·(R/2)/(1−I)` with `I = 0.5%`, rounded down                         | DEX reserve `R` already in the feed; no extra call. An estimate: Jupiter's quote is what you sign                                                |
  | Confidence     | `sigma = (mean − today) / std` of the daily premium vs the NYSE close; rare ≥ 2σ, uncommon ≥ 1σ, else common | GeckoTerminal daily OHLCV + one batched Marketstack request a day, opt-in with `MARKETSTACK_HISTORY=true`; ≥ 10 sessions or no confidence at all |

- **Hysteresis and a 10 s minimum display time** keep commands from flickering.
- **Symbols** are shown one way everywhere: xStocks `NVDAx`, Ondo `NVDAon`, others uppercase.
- **Universe:** the top 20 stocks and ETFs by tokenized market cap that have a Solana token.
- **Reference:** the NYSE previous close from Marketstack, always named with its date. Reiy
  never calls it a live price.
- **Never auto-executes.** Picking a command re-checks it (`POST /api/commands/prepare`); if the
  market moved, the user sees `409 COMMAND_STALE` and why.
- Rules: [`packages/core/src/commands`](packages/core/src/commands) (pure, unit-tested). Spec:
  [§8](packages/docs/technical-specification.md#8-command-feed-core-consumer-experience).

### 2. Best token, explained

For a buy, `prepare` quotes the asset's top two Solana tokens (for example xStocks vs Ondo) with
Jupiter **for the same USDC amount, in parallel**, and picks the one that returns **the most
shares after fees**, normalised by decimals and each mint's Scaled UI multiplier. The user sees
a templated reason, for example _"NVDAx gives 0.4% more NVIDIA shares than NVDAon for $20 after fees."_

### 3. Gasless trade, sign only

1. `prepare` (or `POST /api/swap/quote`) returns Jupiter Swap API v2 `/order`'s unsigned
   transaction. Amounts are raw integer base units; no floating point on token amounts.
2. The user signs in the dialog (Privy embedded wallet from an email login, or Phantom, Solflare,
   Backpack). **Sign only, never send.**
3. `POST /api/swap/execute` forwards it to Jupiter `/execute`, which co-signs and lands it.
4. On success the BFF deletes the wallet's balance and PnL cache keys, so holdings update at once.

Jupiter pays the network fee for a wallet with less than 0.01 SOL on trades of about $10 or more,
so a wallet holding only USDC can trade ("0 SOL Gasless" badge). To keep this on, Reiy sends
**no referral fee and no `slippageBps`**. If Jupiter returns no transaction, the BFF answers
`422 ORDER_NOT_BUILDABLE` and the UI never asks the user to sign.

### 4. Token-2022 safety guard

Before every quote, prepare and Blink, `@reiy/solana` decodes the mint account and applies these
rules:

| Extension          | What Reiy does                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| Pausable           | Paused → trading blocked (`409 TRADE_BLOCKED`, `MINT_PAUSED_BY_ISSUER`); buy commands become alerts |
| Scaled UI Amount   | Applies the active multiplier to amounts; blocks trading ±15 minutes around a multiplier change     |
| Permanent Delegate | Shown to the user: the issuer can move or burn tokens without the holder's signature                |
| Transfer Hook      | Shown when set (the all-zero program id counts as none); trades go through the Jupiter router only  |

Sells use `computeSafeSellRawAmount`: multiplier applied, rounded down, capped at the on-chain
raw balance of the associated token account.

### 5. Blinks (Solana Actions)

`GET/POST /api/actions/rwa/{assetId}?mint=...` turns a listed token into a Blink with $25, $100
and $500 buttons and a custom amount. Only mints that belong to that CoinGecko RWA asset are
accepted. A Blink wallet signs **and sends** the transaction itself, so the BFF only returns
transactions whose sole signer is the user; gasless or RFQ orders that need a co-signer get an
`external-link` back to the in-app flow. See [API.md](apps/web/API.md#solana-actions-blinks).

## CoinGecko data at work

Every call goes through the BFF (`@reiy/coingecko`), with the key on the server only, and through
the shared cache (Upstash Redis in production, memory locally).

| CoinGecko endpoint or stream                                  | Cache        | What it powers                                                                           |
| ------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------- |
| `GET /rwas/markets` (`per_page=250`)                          | 60 s         | Command Feed universe (top 20), Markets table and heat strip, Globe list, landing logos  |
| `GET /rwas/{id}` (tokens, tokenized market data)              | 60 s         | Each asset's Solana mints (`platforms.solana`), logo, the asset sheet's token list       |
| `GET /rwas/{id}/market_chart`                                 | 60 s / 900 s | The stage chart on the Command Deck (`days=1`)                                           |
| `GET /rwas/issuers/{id}`                                      | 300 s        | Issuer badges (xStocks, Ondo) on stock logos                                             |
| `GET /rwas/issuers/list`                                      | 900 s        | `GET /api/rwa/issuers` (issuer filter)                                                   |
| `GET /rwas/{id}/tickers` (`depth=true`)                       | 60 s         | `GET /api/rwa/assets/{id}/tickers`: DEX vs CEX liquidity, ±2% depth                      |
| `GET /onchain/simple/networks/solana/token_price/{mints}`     | 15 s         | Token prices and **DEX reserve** (liquidity gate ≥ $25,000), REST fallback of the stream |
| WebSocket `OnchainSimpleTokenPrice` (`stream.coingecko.com`)  | live         | Live prices pushed into the Command Feed, the deck and the asset sheet                   |
| `GET /onchain/networks/solana/tokens/{mint}/info`             | 300 s        | `GET /api/rwa/tokens/{mint}/info`: GT score, authorities, honeypot flag                  |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders`      | 600 s        | `GET /api/rwa/tokens/{mint}/holders`: 40 holders with labels                             |
| `GET /onchain/wallets/{address}/balances` (`networks=solana`) | 30 s         | The deck's "You" column; invalidated after each swap                                     |
| `GET /onchain/wallets/{address}/pnl` (`networks=solana`)      | 60 s         | "You" column PnL and `take_profit` commands; invalidated after each swap                 |

- One shared WebSocket per server process feeds every browser; with a demo key or a dropped
  stream, one server-side refresher reads `token_price` every 15 s instead (chunks of 30 mints).
- The tickers, token info and holders routes are in the BFF contract and e2e tests; the current
  UI does not show them yet.
- **Attribution:** every BFF response with `/onchain/*` data carries
  `"attribution": "Powered by CoinGecko API"`, and the site footer on every page shows
  "Powered by CoinGecko API" with GeckoTerminal.

Shapes were checked through the CoinGecko MCP server and against the live API with a pro key
([spec §3.3](packages/docs/technical-specification.md#33-live-confirmation-2026-12-09-pro-key)).

## Solana integration

| Piece                   | How Reiy uses it                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Token-2022 extensions   | Decodes Pausable, Scaled UI Amount (multiplier, new multiplier, effective time), Permanent Delegate and Transfer Hook from the mint account |
| RPC reads               | Tokens without a live subscription are read in one `getMultipleAccountsInfo` call (≤ 100 mints)                                             |
| Live mint safety        | Up to 40 watched mints re-read in one `getMultipleAccountsInfo` every 10 s, pushed on change (`accountSubscribe` optional, devnet demo)     |
| Jupiter Swap API v2     | `/order` → user signs → `/execute`; automatic gasless; Ondo tokens forced through USDC                                                      |
| Solana Actions / Blinks | `@solana/actions` headers (`X-Action-Version: 2.2.1`), `actions.json`, single-signer check on the decoded transaction                       |
| Wallets                 | Privy embedded Solana wallets (email login) plus Wallet Standard wallets; Privy loads lazily, only when the user signs in or trades         |
| Devnet live pause demo  | `scripts/demo-mint.ts` creates a Pausable, Scaled UI Token-2022 mint on devnet; `pause` turns its buy command into a safety alert live      |

Mainnet facts checked live: NVDAx carries PermanentDelegate, ScaledUiAmountConfig,
PausableConfig and TransferHook (8 decimals); NVDAon the same minus PermanentDelegate (9 decimals).
How to run the devnet demo:
[hackathon-build-plan.md](packages/docs/hackathon-build-plan.md#running-the-live-pause-demo).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js UI<br/>landing, Command Deck"]
    W["Privy wallet<br/>(sign only)"]
  end
  subgraph Vercel["BFF on Vercel (Next.js 15, Node runtime)"]
    API["REST /api/*<br/>zod validation, geofence"]
    SSE["SSE /api/stream/*<br/>commands, prices, safety"]
    HUB["Command hub<br/>rules, price and safety hubs"]
  end
  UI -- "fetch" --> API
  SSE -- "push" --> UI
  W -. "signed tx" .-> API
  HUB --> SSE
  API --> CGR["CoinGecko REST<br/>/rwas/*, /onchain/*"]
  HUB --> CGR
  HUB --> CGW["CoinGecko WebSocket<br/>OnchainSimpleTokenPrice"]
  API --> JUP["Jupiter Swap API v2<br/>/order, /execute"]
  HUB --> RPC["Solana RPC (QuickNode)<br/>getMultipleAccountsInfo, accountSubscribe"]
  API --> RPC
  HUB --> MS["Marketstack<br/>NYSE end-of-day close"]
  API --> R[("Upstash Redis<br/>shared cache")]
```

**Push, not polling.** Live data (prices, mint safety, the Command Feed) reaches the browser over
Server-Sent Events. The BFF holds one upstream connection per source per server process (the
CoinGecko WebSocket; one batched Solana read per poll for mint safety), shared and
reference-counted across clients. On Vercel a stream ends at the function time limit and
`EventSource` reconnects to a fresh snapshot. The client never polls for live data.

Every handler is a function of `(request, params, deps)` with injected clients, clock and `fetch`,
so it is unit-tested with fakes. Contract: [apps/web/API.md](apps/web/API.md).

## Design

- **Cool-neutral glass.** Blue-black surfaces, steel light, white type. Color only as signals
  (green, red, amber) and in stock logos. Liquid glass only on controls.
- **3D where it pays:** a chrome "REIY" wordmark on the landing, a chrome token coin in the trade
  flow, and the Globe: 24 stocks pinned at their headquarters on a dotted Earth, with live
  premiums from the feed. All three lazy-load and fall back to 2D without WebGL.
- **WCAG AA, measured.** Contrast is measured from Chromium screenshots at 1440 and 390 px (worst
  background pixel behind the glyphs): muted text ≥ 5.0:1, Globe list text ≥ 6.1:1, the
  primary "Buy $20" 13.0:1. Tables in [design-system.md](packages/docs/design-system.md).
- **Reduced motion and transparency** are honoured: no float, spin, drift or travel under
  `prefers-reduced-motion`; solid fills under `prefers-reduced-transparency`.
- **Keyboard first:** J/K or arrows move through commands, Enter acts, B buys; the Globe is a
  focusable group with a list beside it as the screen-reader source of truth.

## Run it locally

Requirements: Node 22 and npm. Docker only for the end-to-end suite.

```bash
npm ci
cp .env.example apps/web/.env.local   # then fill in the keys below
npm run dev -w @reiy/web              # http://localhost:3000
```

| Variable                                             | Required | Notes                                                                                 |
| ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `SOLANA_RPC_URL`                                     | Yes      | Any mainnet RPC, e.g. `https://YOUR-ENDPOINT.solana-mainnet.quiknode.pro/YOUR_TOKEN/` |
| `COINGECKO_PRO_API_KEY` or `COINGECKO_DEMO_API_KEY`  | Yes      | Pro enables the WebSocket stream; demo uses the 15 s REST refresh                     |
| `MARKETSTACK_API_KEY` (or `FINNHUB_API_KEY`)         | Yes      | NYSE close; Marketstack free plan is end-of-day only, 100 requests/month              |
| `JUPITER_API_KEY`                                    | No       | Keyless works at a lower rate limit                                                   |
| `NEXT_PUBLIC_PRIVY_APP_ID`                           | No       | Without it the trade flow is a preview ("Wallet not configured")                      |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No       | Without them the BFF uses an in-memory cache; Vercel's `KV_REST_API_*` also work      |
| `DEMO_ASSET_MINT`                                    | No       | Devnet pause demo only; leave empty in production                                     |

Checks (the same as CI):

| Command            | What it runs                                                                          | Result (10 December 2026)      |
| ------------------ | ------------------------------------------------------------------------------------- | ------------------------------ |
| `npm run check`    | ESLint, Prettier, `tsc` for every workspace, Vitest                                   | Passes: 109 files, 1,456 tests |
| `npm test`         | Vitest only (unit and component tests, fakes, no network)                             | 1,456 tests in about 25 s      |
| `npm run test:e2e` | Production Docker image against mocked CoinGecko, Jupiter, Marketstack and Solana RPC | 10 files, 173 tests pass       |

Behind a TLS-intercepting proxy, pass its CA to the Docker build:
`E2E_EXTRA_CA_CERTS=/path/to/ca.pem npm run test:e2e`. Clean up with `npm run test:e2e:down`.
More developer rules: [AGENTS.md](AGENTS.md) and [apps/web/FRONTEND.md](apps/web/FRONTEND.md).

## Safety and honesty

- **Not financial advice.** Commands are rule outputs over public data, not recommendations.
- **Real funds.** Trades are real Solana mainnet transactions. Only the "Reiy Demo Stock
  (devnet)" token is devnet, and it can never be bought.
- **Geofenced.** `/api/swap/*`, `/api/actions/*` and `/api/commands/prepare` answer
  `451 Unavailable For Legal Reasons` to requests from the United States (`x-vercel-ip-country`).
- **Keys stay on the server.** No API key in `NEXT_PUBLIC_*`, responses or logs; 5xx errors are
  generic.

**Verified live** (pro key and mainnet, 9–10 December 2026): RWA token shapes and Solana mints,
issuer ids, 40 top holders, 100-mint `token_price` requests, `networks=solana` wallet calls, the
WebSocket protocol, the Token-2022 extensions of NVDAx and NVDAon, keyless Jupiter orders, Ondo
routing through USDC with `gasless: true`, Marketstack plan limits. Details:
[spec §3.3](packages/docs/technical-specification.md#33-live-confirmation-2026-12-09-pro-key).

**Needs live confirmation** (marked "Needs live confirmation" in the
[technical specification](packages/docs/technical-specification.md)):

- Whether CoinGecko accepts the attribution once in the site footer.
- Whether CoinGecko's onchain price already reflects the Scaled UI multiplier (the multiplier is
  shown next to the premium until then).
- How often Blink orders stay gasless with `excludeRouters=jupiterz`, and whether dial.to and X
  render an `external-link` Action response.
- Minimum CoinGecko plan per endpoint and the WebSocket auth error shape.

**Known limitations**

- The reference is the **previous NYSE close** (Marketstack free plan), not a live US quote.
- Trades below about $10 from a USDC-only wallet are not gasless; the UI warns.
- On Vercel, SSE streams restart at the function time limit (short gap, then a fresh snapshot),
  and each instance keeps its own upstream connections and feed state.
- There is no Blink share button in the UI yet; Blinks are served by the Actions routes.
- Tickers depth, token info and top holders are BFF routes without a UI yet.

## Repository map

npm workspaces monorepo. Workspace packages ship TypeScript source; the Next app transpiles them.

| Path                                                   | What it is                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                                 | Next.js 15 app: landing, Command Deck, BFF routes, SSE streams                |
| [`apps/web/src/server`](apps/web/src/server)           | BFF internals: dependency container, handlers, command hub, streams           |
| [`packages/core`](packages/core)                       | Pure domain logic: Command Feed rules, raw amounts, Ondo pair guard, geofence |
| [`packages/solana`](packages/solana)                   | Token2022SafetyGuard: mint decoding and safety rules                          |
| [`packages/coingecko`](packages/coingecko)             | CoinGecko REST client and WebSocket price stream                              |
| [`packages/jupiter`](packages/jupiter)                 | Jupiter Swap API v2 `/order` and `/execute` client                            |
| [`packages/reference-price`](packages/reference-price) | NYSE session calendar and reference closes (Marketstack, Finnhub)             |
| [`packages/cache`](packages/cache)                     | Cache interface: memory and Upstash Redis, wallet cache keys                  |
| [`packages/config`](packages/config)                   | Server env validation with zod                                                |
| [`packages/docs`](packages/docs)                       | Specification, design system, hackathon plan                                  |
| [`e2e`](e2e)                                           | Docker end-to-end suite and the mock upstream server                          |
| [`scripts`](scripts)                                   | Devnet demo mint, globe dot builder                                           |

**Documents**

- [Technical specification](packages/docs/technical-specification.md): architecture, CoinGecko,
  Token-2022, Jupiter, Blinks, Command Feed.
- [BFF API contract](apps/web/API.md): routes, bodies, status and error codes, SSE events.
- [Design system](packages/docs/design-system.md) and [frontend guide](apps/web/FRONTEND.md).
- [Hackathon build plan](packages/docs/hackathon-build-plan.md): demo script and the devnet pause
  demo.
- [AGENTS.md](AGENTS.md): rules for contributors and coding agents.

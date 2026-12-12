# Reiy Finance

![Reiy Finance landing page: the chrome REIY wordmark over tokenized US stocks on Solana](packages/docs/images/landing.webp)

**Tokenized US stocks on Solana, as plain-language commands.** Reiy tells you what to buy, through
which token, and what the issuer can do to your wallet. Every trade is checked on-chain before you
sign and is gasless from USDC.

- Live app: **https://reiy.finance** (landing with the live Command Feed)
- Command Deck: **https://reiy.finance/app** (Commands, Markets and Globe views)
- For AI agents: [`/llms.txt`](apps/web/public/llms.txt) and the [judging guide](packages/docs/judging-guide.md)

Built for the CoinGecko × Superteam "Long Tail" hackathon, Consumer Apps track. This README is a
technical overview for developers and reviewers.

## Why it matters

Tokenized stocks are a long-tail market: dozens of thin tokens per issuer, priced 24/7 against a
stock that trades 6.5 hours a day. Reiy is built around three mechanisms that only exist for
tokenized stocks:

1. **Session-aware premium.** Each token is priced against the NYSE previous close, and buy
   commands only fire while the NYSE is closed. During the session a gap to yesterday's close is
   just the stock moving, so Reiy stays silent instead of calling it a discount.
2. **Best token across issuers.** xStocks and Ondo tokens of the same stock are quoted for the
   same USDC and compared in underlying shares, normalised by decimals and each mint's Scaled UI
   multiplier.
3. **Issuer powers, read before you sign.** The Token-2022 mint is decoded before every trade:
   pause and multiplier changes block it; permanent delegate and transfer hook are disclosed.

Every claim maps to code, tests and a live check in the
[judging guide](packages/docs/judging-guide.md).

## Contents

- [Why it matters](#why-it-matters)
- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Core flows](#core-flows)
- [Algorithms](#algorithms)
- [External APIs](#external-apis)
- [Run it locally](#run-it-locally)
- [Testing](#testing)
- [Repository map](#repository-map)
- [Limits and open questions](#limits-and-open-questions)
- [Documents](#documents)

## What it does

One stock has several tokens on Solana. NVIDIA, for example, has xStocks `NVDAx` and Ondo
`NVDAon`. Before buying one, a user has to answer three questions:

1. **Is this a good price?** The token trades 24/7; the NYSE does not.
2. **Which token?** Price, liquidity and fees differ by issuer.
3. **What can the issuer do?** These are Token-2022 mints. Issuers can pause them, rescale
   balances and move tokens through a permanent delegate.

Reiy answers all three on one screen:

| Feature           | What happens                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Command Feed      | Up to 5 commands such as _"Buy S&P 500 ETF 1.0% below the NYSE close of Dec 8, through SPYx"_                           |
| Best token        | Quotes the top two tokens of the stock for the same USDC amount and picks the one with the most shares                  |
| Token-2022 safety | Decodes the mint before every quote, prepare and Blink; blocks paused mints and multiplier changes                      |
| Gasless trades    | Jupiter Swap API v2 `/order` and `/execute`; a USDC-only wallet can trade about $10 or more                             |
| Share and Blinks  | Share any listed stock to X or Telegram; the link unfurls into a buy Blink with $25, $100 and $500                      |
| Command Deck      | Commands view, a Markets table of 20 assets and a 3D Globe of stocks at their headquarters                              |
| Holdings          | Every position with balance, live price, value, PnL, gap to the close and safety; Buy more or Sell 25 / 50 / 75 % / Max |

Commands come from fixed, deterministic rules over measured data. There is no AI in the
decision, and Reiy never trades on its own: the user always signs.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js UI<br/>landing, Command Deck"]
    W["Wallet<br/>Privy or Wallet Standard<br/>(sign only)"]
  end
  subgraph BFF["BFF: Next.js 15 route handlers, Node runtime"]
    API["REST /api/*<br/>zod validation, US geofence"]
    SSE["SSE /api/stream/*<br/>commands, prices, safety"]
    HUB["Command hub<br/>rules + price and safety hubs"]
  end
  UI -- "fetch" --> API
  SSE -- "push" --> UI
  W -. "signed transaction" .-> API
  HUB --> SSE
  API & HUB --> CG["CoinGecko REST<br/>/rwas/*, /onchain/*"]
  HUB --> CGW["CoinGecko WebSocket<br/>OnchainSimpleTokenPrice"]
  API --> JUP["Jupiter Swap API v2<br/>/order, /execute"]
  API & HUB --> RPC["Solana RPC<br/>getMultipleAccountsInfo"]
  HUB --> REF["NYSE closes<br/>Finnhub, Marketstack fallback"]
  API & HUB --> R[("Redis cache<br/>Upstash, or memory")]
```

- **Backend for frontend (BFF).** The browser calls only `/api/*`. All API keys stay on the
  server. Every handler is a function of `(request, params, deps)` with injected clients, clock
  and `fetch`, so it is unit-tested with fakes. Contract: [apps/web/API.md](apps/web/API.md).
- **Push, never poll.** Prices, mint safety and the Command Feed reach the browser over
  Server-Sent Events (SSE). The BFF holds one upstream connection per source per process, shared
  and reference-counted across clients. On serverless hosts a stream ends at the function time
  limit and `EventSource` reconnects to a fresh snapshot.
- **Pure domain core.** Rules, amounts and guards live in [`packages/core`](packages/core) and
  [`packages/solana`](packages/solana) with no I/O, so they are tested in isolation.

## Core flows

### 1. Live Command Feed

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant S as /api/stream/commands
  participant H as Command hub
  participant CG as CoinGecko
  participant RPC as Solana RPC
  participant REF as Finnhub / Marketstack
  B->>S: EventSource (optional ?wallet=)
  S->>H: subscribe
  H->>CG: /rwas/markets: top 20 assets with a Solana token
  H->>CG: WebSocket OnchainSimpleTokenPrice: price + DEX reserve per mint
  H->>RPC: getMultipleAccountsInfo every 10 s: Token-2022 safety
  H->>REF: NYSE previous close per ticker (cached until the next close)
  H->>H: rules, hysteresis, 10 s minimum display, rank, top 5
  H-->>S: snapshot, then upsert / remove
  S-->>B: event: snapshot | upsert | remove
```

### 2. Buy from a command

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant API as BFF
  participant RPC as Solana RPC
  participant J as Jupiter Swap API v2
  U->>B: Pick Buy 20 USDC
  B->>API: POST /api/commands/prepare (commandId, amount, taker)
  API->>API: Geofence (451 for US), re-check the rule on fresh data
  API->>RPC: Read every mint of the asset (Token2022SafetyGuard)
  alt Paused, or a multiplier change within 15 minutes
    API-->>B: 409 COMMAND_STALE (TOKEN_BLOCKED)
  end
  API->>RPC: USDC balance of the taker
  alt Not enough USDC
    API-->>B: 422 ORDER_NOT_BUILDABLE (INSUFFICIENT_FUNDS)
  end
  par Same USDC amount, two tokens
    API->>J: GET /order (token A)
  and
    API->>J: GET /order (token B)
  end
  API->>API: chooseBestQuote: most shares after fees
  API-->>B: unsigned transaction + chosen token + reason
  B->>U: Review screen
  U->>B: Sign in wallet (sign only, never send)
  B->>API: POST /api/swap/execute (signedTransaction, requestId)
  API->>J: POST /execute (Jupiter lands it, gasless when eligible)
  API->>API: Invalidate the taker's balance and PnL cache
  API-->>B: Success + signature and Solscan link
```

### 3. Token-2022 safety guard

```mermaid
flowchart TD
  A[Mint address] --> B[Read mint account<br/>getMultipleAccountsInfo]
  B --> C{"Token-2022?"}
  C -- no --> OK[Tradable]
  C -- yes --> D{"Pausable: paused?"}
  D -- yes --> X1[Blocked: MINT_PAUSED_BY_ISSUER]
  D -- no --> E{"Scaled UI Amount:<br/>multiplier change<br/>within 15 minutes?"}
  E -- yes --> X2[Blocked: MULTIPLIER_TRANSITION_WINDOW]
  E -- no --> F[Tradable, with disclosures:<br/>permanent delegate, transfer hook,<br/>active multiplier]
```

Sells use `computeSafeSellRawAmount`: the Scaled UI multiplier is applied, the result is rounded
down and capped at the raw on-chain balance. Token amounts are raw base-unit integers (`bigint`
or integer strings), never floats.

### 4. NYSE reference close

```mermaid
sequenceDiagram
  autonumber
  participant H as Command hub
  participant F as Finnhub /quote
  participant M as Marketstack /eod/latest
  H->>F: quote(NVDA)
  alt Regular session running
    F-->>H: pc = close of the last finished session
  else Market closed
    F-->>H: c = close of the session of t
  end
  opt Finnhub fails
    H->>M: eod/latest (fallback, each ticker counts as one request)
  end
  Note over H: Quotes are labelled eod_close and always shown with their date
```

## Algorithms

All rules are deterministic. Thresholds live in
[`packages/core/src/commands/constants.ts`](packages/core/src/commands/constants.ts).

| Rule or signal        | Definition                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `buy_below_reference` | NYSE outside its regular session; best token ≥ 0.8% below the previous close; DEX reserve ≥ $25,000. Exits below 0.5% |
| `off_hours_gap`       | NYSE outside its regular session; best token ≥ 1.5% above the close. Exits below 1.0%. Informational only             |
| `safety_alert`        | The guard blocks a watched token, in any session                                                                      |
| `take_profit`         | With a wallet: unrealized PnL on a held token ≥ 5%. Action: sell half                                                 |
| Premium               | `premium = tokenPrice / nyseClose − 1`                                                                                |
| Suggested size        | Constant-product estimate: `impact(x) = x / (R/2 + x)`, `maxSize = I·(R/2)/(1−I)` with `I = 0.5%`                     |
| Confidence (opt-in)   | `sigma = (mean − today) / std` of daily premiums over about 21 sessions; rare ≥ 2σ, uncommon ≥ 1σ; ≥ 10 sessions      |
| Best token            | Most output shares for the same USDC input, normalised by decimals and the active multiplier                          |

Buy and gap commands leave at the opening bell (`MARKET_OPEN`): during the regular session a gap
to yesterday's close means the stock moved, not that the token is cheap. Picking a command
re-checks it; if it no longer holds the API answers `409 COMMAND_STALE` with the reason.

## External APIs

| Provider            | Endpoints                                                                                             | Use                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| CoinGecko RWA       | `/rwas/markets`, `/rwas/{id}`, `/rwas/{id}/market_chart`, `/rwas/{id}/tickers`, `/rwas/issuers/*`     | Universe, Solana mints, logos, charts             |
| CoinGecko onchain   | `/onchain/simple/networks/solana/token_price`, `/tokens/{mint}/info`, `/top_holders`, `/pools`, OHLCV | Prices, DEX reserve, token data, history          |
| CoinGecko wallets   | `/onchain/wallets/{address}/balances`, `/pnl` (always `networks=solana`)                              | Holdings, PnL, `take_profit`                      |
| CoinGecko WebSocket | `OnchainSimpleTokenPrice`                                                                             | Live prices (REST refresh every 15 s as fallback) |
| Solana RPC          | `getMultipleAccountsInfo`, `getParsedTokenAccountsByOwner`, `getBalance`                              | Token-2022 safety, balance prechecks              |
| Jupiter             | Swap API v2 `GET /order`, `POST /execute`                                                             | Quotes and gasless execution                      |
| Finnhub             | `/quote`                                                                                              | NYSE previous close (primary)                     |
| Marketstack         | `/v2/eod/latest`, `/v2/eod`                                                                           | Fallback close; daily history for confidence      |

Every response that carries CoinGecko `/onchain/*` data includes
`"attribution": "Powered by CoinGecko API"`, and the site footer on every page credits CoinGecko
and GeckoTerminal.

## Run it locally

Requirements: Node 22 and npm. Docker only for the end-to-end suite.

```bash
npm ci
```

```bash
cp .env.example apps/web/.env.local
```

```bash
npm run dev -w @reiy/web
```

The app runs at http://localhost:3000.

| Variable                                             | Required | Notes                                                                    |
| ---------------------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `SOLANA_RPC_URL`                                     | Yes      | Any mainnet RPC                                                          |
| `COINGECKO_PRO_API_KEY` or `COINGECKO_DEMO_API_KEY`  | Yes      | Pro enables the WebSocket; demo uses the 15 s REST refresh               |
| `FINNHUB_API_KEY` and/or `MARKETSTACK_API_KEY`       | Yes      | With both, Finnhub serves closes and Marketstack is the fallback         |
| `MARKETSTACK_HISTORY`                                | No       | `true` turns on confidence; costs about 20 Marketstack requests a day    |
| `JUPITER_API_KEY`                                    | No       | Keyless works at a lower rate limit                                      |
| `NEXT_PUBLIC_PRIVY_APP_ID`                           | No       | Without it the trade flow is a preview                                   |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No       | Without them the BFF uses an in-memory cache (`KV_REST_API_*` also work) |
| `DEMO_ASSET_MINT`                                    | No       | Devnet pause demo only; leave empty in production                        |

All variables are documented in [`.env.example`](.env.example).

## Testing

| Command            | What it runs                                                                | Result (11 Dec 2026)   |
| ------------------ | --------------------------------------------------------------------------- | ---------------------- |
| `npm run check`    | ESLint, Prettier, `tsc` for every workspace, Vitest                         | 116 files, 1,696 tests |
| `npm test`         | Vitest only: unit and component tests with fakes, no network                | 1,696 tests            |
| `npm run test:e2e` | Production Docker image against mocked CoinGecko, Jupiter, Marketstack, RPC | 12 files, 185 tests    |

Behind a TLS-intercepting proxy, pass its CA to the Docker build:
`E2E_EXTRA_CA_CERTS=/path/to/ca.pem npm run test:e2e`. Clean up with `npm run test:e2e:down`.

## Repository map

npm workspaces monorepo. Workspace packages ship TypeScript source; the Next app transpiles them.

| Path                                                   | What it is                                                              |
| ------------------------------------------------------ | ----------------------------------------------------------------------- |
| [`apps/web`](apps/web)                                 | Next.js 15 app: landing, Command Deck, BFF routes, SSE streams          |
| [`apps/web/src/server`](apps/web/src/server)           | BFF internals: dependency container, handlers, command hub, streams     |
| [`packages/core`](packages/core)                       | Pure domain logic: Command Feed rules, signals, raw amounts, pair guard |
| [`packages/solana`](packages/solana)                   | Token2022SafetyGuard: mint decoding, safety rules, batched reads        |
| [`packages/coingecko`](packages/coingecko)             | CoinGecko REST client and WebSocket price stream                        |
| [`packages/jupiter`](packages/jupiter)                 | Jupiter Swap API v2 `/order` and `/execute` client                      |
| [`packages/reference-price`](packages/reference-price) | NYSE calendar and reference closes (Finnhub, Marketstack)               |
| [`packages/cache`](packages/cache)                     | Cache interface: memory and Upstash Redis                               |
| [`packages/config`](packages/config)                   | Server env validation with zod                                          |
| [`packages/docs`](packages/docs)                       | Specification, design system, judging guide, demo plan                  |
| [`e2e`](e2e)                                           | Docker end-to-end suite and mock upstream server                        |
| [`scripts`](scripts)                                   | Devnet demo mint, globe dot builder                                     |

## Limits and open questions

- **Not financial advice.** Commands are rule outputs over public data.
- **Real funds.** Trades are Solana mainnet transactions. Only "Reiy Demo Stock (devnet)" is
  devnet, and it cannot be bought.
- **Geofenced.** `/api/swap/*`, `/api/actions/*` and `/api/commands/prepare` answer `451` to
  requests from the United States.
- **The reference is the previous NYSE close**, not a live US quote, and is always shown with its
  date.
- Trades below about $10 from a USDC-only wallet are not gasless; the UI says so before signing.
- Items still to confirm on live data are listed under "Needs live confirmation" in the
  [technical specification](packages/docs/technical-specification.md).

## Documents

| Document                                                                                | For                                                         |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Technical specification](packages/docs/technical-specification.md)                     | Product and integration spec, the source of truth           |
| [BFF API contract](apps/web/API.md)                                                     | Routes, bodies, status and error codes, SSE events          |
| [Judging guide](packages/docs/judging-guide.md)                                         | Reviewers and their agents: claims and where to verify them |
| [Design system](packages/docs/design-system.md), [frontend guide](apps/web/FRONTEND.md) | UI rules and components                                     |
| [Hackathon build plan](packages/docs/hackathon-build-plan.md)                           | Demo script and the devnet pause demo                       |
| [AGENTS.md](AGENTS.md)                                                                  | Rules for contributors and coding agents                    |
| [`/llms.txt`](apps/web/public/llms.txt)                                                 | Machine-readable overview, served at reiy.finance/llms.txt  |

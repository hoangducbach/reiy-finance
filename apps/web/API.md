# Reiy Finance BFF API

The BFF is the only caller of CoinGecko, Jupiter, Finnhub, Marketstack and the Solana RPC. All
keys stay on the server. This file is the contract between the route handlers, the end-to-end
tests and the frontend. Base URL in production: https://reiy.finance.

## Conventions

- JSON in and out. Success bodies are `{ "data": ... }`.
- Errors are `{ "error": { "code": string, "message": string, "details"?: unknown } }`:

  | Status | `code`                | When                                                                   |
  | ------ | --------------------- | ---------------------------------------------------------------------- |
  | 400    | `BAD_REQUEST`         | Invalid params or body, invalid address, invalid symbol                |
  | 404    | `NOT_FOUND`           | Unknown mint account, unknown symbol, unknown RWA                      |
  | 409    | `TRADE_BLOCKED`       | Token2022SafetyGuard blocked the trade (`details.blockReason`)         |
  | 422    | `ORDER_NOT_BUILDABLE` | Jupiter quoted but returned no transaction (`details.reason`, code)    |
  | 451    | `GEO_BLOCKED`         | Swap or Actions request from the United States                         |
  | 409    | `COMMAND_STALE`       | A picked command no longer holds (`details.reason`, `details.current`) |
  | 429    | `RATE_LIMITED`        | An upstream API rate-limited us                                        |
  | 502    | `UPSTREAM_ERROR`      | An upstream API failed                                                 |
  | 500    | `CONFIG_ERROR`        | Server env is invalid (message stays generic)                          |
  | 500    | `INTERNAL_ERROR`      | Anything else (message stays generic)                                  |

- Handlers live in `src/server/handlers/*` as functions of `(request, params, deps)` and are unit
  tested with fake deps. `src/app/**/route.ts` files only wire them to `getServerDeps()` through
  `withErrorHandling`.
- Every route is dynamic (`export const dynamic = 'force-dynamic'`) and runs on the Node runtime.
- Responses that carry `/onchain/*` data include `"attribution": "Powered by CoinGecko API"`
  next to `data` (spec §3.2).

## Health

`GET /api/health` → `200 { "status": "ok" }`. No config or upstream access.

## Market data: `/api/rwa/*`

| Route                                                                 | Upstream                              | Notes                                           |
| --------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| `GET /api/rwa/screener?asset_type&issuer&order&page&per_page`         | `/rwas/markets`                       | `per_page` default 250, max 250                 |
| `GET /api/rwa/issuers`                                                | `/rwas/issuers/list`                  |                                                 |
| `GET /api/rwa/issuers/{id}`                                           | `/rwas/issuers/{id}`                  | trimmed to `{ id, name, image }`, see below     |
| `GET /api/rwa/assets/{id}`                                            | `/rwas/{id}`                          | adds `solanaTokens` (tokens with a Solana mint) |
| `GET /api/rwa/assets/{id}/tickers?order&issuer_ids&exchange_ids&page` | `/rwas/{id}/tickers`                  | `depth=true` always                             |
| `GET /api/rwa/assets/{id}/chart?days&interval`                        | `/rwas/{id}/market_chart`             | `days` 1..365 or `max`, default 1               |
| `GET /api/rwa/tokens/{mint}/safety`                                   | Solana RPC                            | `TokenSafetyReport`, never cached               |
| `GET /api/rwa/tokens/{mint}/info`                                     | `/onchain/.../tokens/{mint}/info`     | attribution                                     |
| `GET /api/rwa/tokens/{mint}/holders`                                  | `/onchain/.../top_holders`            | attribution, 40 holders                         |
| `GET /api/rwa/tokens/prices?mints=a,b,c`                              | `/onchain/simple/.../token_price`     | up to 100 mints, attribution                    |
| `GET /api/rwa/wallets/{address}/balances`                             | `/onchain/wallets/{address}/balances` | `networks=solana` only, attribution             |
| `GET /api/rwa/wallets/{address}/pnl`                                  | `/onchain/wallets/{address}/pnl`      | `networks=solana` only, attribution             |
| `GET /api/rwa/watchlist`                                              | command hub memory (see below)        | attribution, `s-maxage=15`                      |

`GET /api/rwa/issuers/{id}` returns only what an issuer badge needs, not the upstream token list
(hundreds of tokens for xStocks): `{ data: { id: string, name: string, image: string | null } }`.
`image` is the issuer logo (`image.small`, then `thumb`, then `large`) when it is an absolute
`https:` URL, else `null`. `id` must be a slug (`400 BAD_REQUEST` otherwise); an unknown issuer is
`404 NOT_FOUND`. Cached like `/rwas/issuers/{id}` (300 s).

`GET /api/rwa/watchlist` (no params) returns the command hub's whole watchlist (see "Commands
(Command Feed)") as the hub holds it in memory: the same prices (live ticks first), DEX reserves,
NYSE closes and Token2022SafetyGuard reports the feed is evaluated on, for every watched asset,
not only those with a command.

```ts
interface WatchlistData {
  updatedAt: string; // ISO time of the hub's last evaluation
  session: 'REGULAR' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';
  assets: {
    assetId: string; // CoinGecko RWA id
    assetName: string;
    ticker: string; // e.g. "NVDA"
    assetImage: string | null; // https logo, as in Command.assetImage
    reference: { closeUsd: number; date: string } | null; // NYSE close (end of day only)
    displayMint: string | null; // the token the feed would show (core bestDisplayToken)
    tokens: {
      mint: string;
      symbol: string; // display symbol (core displayTokenSymbol): "NVDAx", "NVDAon", "NBIS"
      issuerId: string | null;
      priceUsd: number | null;
      reserveUsd: number | null;
      premiumPct: number | null; // % vs reference.closeUsd (core premiumPct), null when unknown
      safety: {
        tradable: boolean;
        blockedReason: 'MINT_PAUSED_BY_ISSUER' | 'MULTIPLIER_TRANSITION_WINDOW' | null;
        isPaused: boolean;
        inMultiplierTransitionWindow: boolean;
        isToken2022: boolean;
        permanentDelegate: string | null;
        transferHookProgramId: string | null;
      } | null; // null while unknown, which never counts as tradable
    }[];
  }[];
}
```

- `200 { data: WatchlistData, attribution }`, `Cache-Control: public, max-age=0, s-maxage=15`.
  Assets keep the hub's order (tokenized market cap, descending).
- No upstream call while the hub runs. A read starts a stopped hub and keeps it running for 60 s
  after the last read (`watchlistLeaseMs`), so reads without a stream client stay warm too.
- Cold hub: the read waits up to 5 s (`readyTimeoutMs`) for the first evaluation, then answers
  `503 UPSTREAM_ERROR` ("The watchlist is still loading") with `Retry-After: 5` and
  `Cache-Control: no-store`. It never returns a silently empty list for a hub that has not
  loaded; an empty `assets` means the watchlist itself is empty (for example CoinGecko failed on
  the first load).
- The devnet demo asset is not part of it (it stays feed-only).
- Live changes still arrive through `/api/stream/commands`; clients refetch this route on window
  focus and after feed updates, never on a timer.

Images: every logo the BFF puts in its own fields (`image` above, `Command.assetImage`) is an
absolute `https:` URL or `null`; anything else from upstream is dropped. `GET /api/rwa/assets/{id}`
passes CoinGecko's `image` set (`thumb`, `small`, `large`) through unchanged, so clients validate
those URLs themselves.

## Reference price

`GET /api/reference-price/{symbol}` → `{ data: ReferencePriceQuote }`. Symbol is a US ticker such
as `NVDA`. In MVP mode `priceUsd` is the latest final NYSE close (`priceKind: "eod_close"`), from
Finnhub first and Marketstack when Finnhub fails.

## Swap: `/api/swap/*`

All amounts in requests are decimal strings in UI units. USDC is the quote asset for every issuer in
the MVP, so the Ondo USDC-only rule always holds.

`POST /api/swap/quote`

```json
{
  "issuer": "xstocks-ecosystem",
  "side": "buy",
  "rwaMint": "<mint>",
  "amount": "25",
  "taker": "<wallet>"
}
```

- `issuer`: the CoinGecko issuer id of the token (`solanaTokens[].issuer_details.id` from
  `/api/rwa/assets/{id}`, for example `xstocks-ecosystem` or `ondo-tokenized-assets`), or a short
  name (`xstocks`, `ondo`, `tessera`, `oro`). Any well-formed id is accepted; ids without their own
  routing rule resolve to `other`. A malformed id is `400`.
- `side: "buy"`: USDC → `rwaMint`, `amount` in USDC (6 decimals).
- `side: "sell"`: `rwaMint` → USDC, `amount` in displayed RWA units (at most the mint's decimals
  places). The BFF reads the raw balance of the taker's associated token account (the only account
  Jupiter spends from; a frozen ATA counts as 0) and computes the raw amount with
  `computeSafeSellRawAmount` (Scaled UI multiplier, capped at that balance). A zero balance is
  `422 ORDER_NOT_BUILDABLE` with reason `INSUFFICIENT_FUNDS` (see below). An amount above the
  balance is capped silently; `inAmount` shows the result.
- The RWA mint goes through the Token2022SafetyGuard first. Blocked → `409 TRADE_BLOCKED`.
- Buy: after the guard, the BFF reads the taker's USDC associated token account (one
  `getParsedTokenAccountsByOwner` call; a missing or frozen account counts as 0) and compares raw
  units. Less than the order → `422 ORDER_NOT_BUILDABLE`, reason `INSUFFICIENT_FUNDS`, and Jupiter
  is not called.
- `enforceIssuerPairConstraints` runs on the final params.
- Jupiter returns no transaction → `422 ORDER_NOT_BUILDABLE` with `details: { reason, code }`.
- Jupiter returns a transaction the taker pays fees for (not gasless): the BFF reads the taker's SOL
  (one `getBalance` call). Under 0.005 SOL (`5000000` lamports: signature and priority fees plus
  rent for a new token account) → `422 ORDER_NOT_BUILDABLE`, reason `INSUFFICIENT_SOL_FOR_GAS`,
  and no transaction is returned. Gasless orders cost no extra RPC call.
- `422 ORDER_NOT_BUILDABLE` `details.reason` values:

  | `reason`                         | When                                                                    | Extra `details`                                 |
  | -------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
  | `INSUFFICIENT_FUNDS`             | BFF check: USDC below the buy amount, or an empty RWA account on a sell | `mint`, `needRaw` (null for sells), `haveRaw`   |
  | `INSUFFICIENT_SOL_FOR_GAS`       | BFF check: self-paid order under 0.005 SOL; or Jupiter's `errorCode`    | `needLamports`, `haveLamports` (BFF check only) |
  | `BELOW_GASLESS_MINIMUM`          | Jupiter: under the gasless minimum (about $10)                          |                                                 |
  | `MISSING_TOKEN_ACCOUNT`          | Jupiter: no token account for the input token                           |                                                 |
  | `NO_QUOTE`                       | Jupiter `/order` answered HTTP 400: no router or market maker quoted    |                                                 |
  | `QUOTE_NOT_BUILDABLE`, `UNKNOWN` | Jupiter: anything else                                                  |                                                 |

  `code` is Jupiter's `errorCode`, or `null` for the BFF's own checks. Amounts are raw integer
  strings. The client shows these reasons as plain sentences and never asks the wallet to sign.

- `200` body:

```json
{
  "data": {
    "requestId": "...",
    "transaction": "<base64 unsigned tx>",
    "inAmount": "...",
    "outAmount": "...",
    "gasless": true,
    "router": "metis",
    "feeBps": 10,
    "expireAt": "...",
    "safety": { "...TokenSafetyReport": true }
  }
}
```

`POST /api/swap/execute`

```json
{ "signedTransaction": "<base64>", "requestId": "...", "taker": "<wallet>" }
```

- Forwards to Jupiter `/execute`.
- On `Success`: deletes the taker's wallet balance and PnL cache keys, returns
  `200 { data: { status: "Success", signature, ... } }`.
- On `Failed`: returns `200 { data: { status: "Failed", code, message, signature } }` and keeps the
  cache (the trade did not land).

## Solana Actions (Blinks)

Actions announce `X-Action-Version: 2.2.1` (spec) and `X-Blockchain-Ids` for Solana mainnet.

- `GET /actions.json` → action rules mapping `/rwa/*` to `/api/actions/rwa/*` and
  `/api/actions/**` to itself. Cached `public, max-age=3600`.
- `OPTIONS` on every Actions route → `204` with the Actions CORS headers.
- `GET /api/actions/rwa/{assetId}?mint={MINT}` → `ActionGetResponse` with buy buttons for $25,
  $100 and $500 USDC plus a custom `amount` input (max 10,000, at most 6 decimals). The icon is the
  CoinGecko asset image. Labels name the token by its display symbol ("Buy NVDAx", core
  `displayTokenSymbol`); the transaction is built from the mint.
  - `400`: invalid asset id or mint, or a mint that is not one of the asset's Solana tokens.
  - `404`: unknown asset. `429`/`502`: upstream failure.
  - A blocked mint still answers `200` with `disabled: true` and the reason in `error.message`.
- `POST /api/actions/rwa/{assetId}?mint={MINT}&amount={USDC}` with `{ "account": "<wallet>" }` →
  `ActionPostResponse` `{ type: "transaction", transaction, message }` with the unsigned Jupiter
  transaction (buy only, USDC input, no referral, no `slippageBps`).
  - In a blink the wallet signs and sends the transaction itself; nothing calls Jupiter
    `/execute`. So the order is requested with `excludeRouters=jupiterz` (JupiterZ RFQ quotes
    always need the market maker's signature, added at `/execute`), and the BFF decodes the
    transaction: it is returned only when its required signers are exactly `[account]`.
  - Otherwise (Jupiter's automatic gasless for a taker with less than 0.01 SOL adds its sponsor as
    fee payer and co-signer) the answer is `200`
    `{ type: "external-link", externalLink, message: "This order is gas-free and must be completed in Reiy." }`
    with `externalLink = {origin}/app?asset={assetId}&mint={MINT}&amount={USDC}`, the Command Deck with
    that token's asset sheet open (amount normalized,
    for example `25.50` → `25.5`). `external-link` is an Actions v2.3 response type.
  - A transaction that does not decode is `502` (`jupiter request failed`).
  - `400`: bad amount (must be `> 0`, `<= 10000`, at most 6 decimals, no sign or exponent), bad
    account, non-JSON body, or a mint that is not one of the asset's Solana tokens.
  - `403`: the mint is blocked by the safety guard. `404`: unknown asset.
  - `422`: Jupiter returned no transaction (for example below the gasless minimum).
  - `429`/`502`: upstream failure.
- Actions responses use the Actions error shape `{ "message": string }` instead of the BFF error
  body, carry `Cache-Control: no-store` and always carry the Actions CORS headers (including on 451).

### Share page `/rwa/{assetId}?mint={MINT}`

The website URL users share (Share on X, Telegram, Copy link). `actions.json` maps `/rwa/*` to
`/api/actions/rwa/*`, so Blink clients unfurl it into the buy Blink. Other clients read the page's
metadata: `og:title` "Buy {asset name} on Solana", a description with the token symbol, and a
per-stock card at `/rwa/{assetId}/opengraph-image` (1200×630 PNG). People who open it are sent to
`/app?asset={assetId}&mint={MINT}`. A mint that is not a token of the asset is dropped; a malformed
asset id is `404`. The page is not geofenced: it builds no transaction.

## Geofencing

`src/middleware.ts` returns `451` for `/api/swap/*`, `/api/actions/*` and
`/api/commands/prepare` when `x-vercel-ip-country` is `US` (any case). Swap and prepare routes get
`{ error: { code: "GEO_BLOCKED" } }`;
Actions routes get the Actions error shape and CORS headers. `OPTIONS` preflights pass through so
Blink clients see a readable 451 on the real request instead of an opaque CORS failure. A missing
header is not blocked.

## Streaming (SSE)

Live prices and mint safety are pushed to clients over Server-Sent Events. Clients open an
`EventSource` and never poll. The BFF holds the upstream connections, one per server process,
shared by every client and reference-counted per mint.

| Route                                | Events                        | Upstream                                                                                                                    |
| ------------------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/stream/prices?mints=a,b`   | `snapshot`, `price`, `status` | CoinGecko WebSocket `OnchainSimpleTokenPrice`                                                                               |
| `GET /api/stream/safety?mint={MINT}` | `safety`                      | Solana safety hub (confirmed): one batched `getMultipleAccountsInfo` per poll for every watched mint, or `accountSubscribe` |

- Safety hub (spec §2.3): with `SOLANA_SAFETY_TRANSPORT=poll` (default) it reads every watched
  mint in one `getMultipleAccountsInfo` per 100 mints every `SOLANA_SAFETY_POLL_MS` (default
  10000, minimum 2000) and sends a `safety` event only when the report changes, so a change
  reaches clients within one interval. Multiplier window boundaries are pushed on time. On RPC
  failures it keeps the last report and backs off up to 60 s. `subscribe` uses one
  `accountSubscribe` per mint (paid RPC plans; failed subscribes back off). Trade routes never use
  these reports: they read the mint fresh before building.

- `mints`: 1 to 50 comma-separated base58 addresses, trimmed and deduplicated. `mint`: one base58
  address.
- Invalid params return the normal JSON error (`400 BAD_REQUEST`) before any stream starts. On
  the safety route the first read of the mint happens before the stream too, so an unknown mint is
  `404 NOT_FOUND` and an RPC failure is `502 UPSTREAM_ERROR`, as on `/api/rwa/tokens/{mint}/safety`.
- Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache,
no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- The stream opens with `retry: 3000` and sends a `: heartbeat` comment every 15 s. Each event is
  `event: <name>` plus one `data: <JSON>` line.
- Closing the `EventSource` (or any disconnect) releases the client's upstream subscriptions.

### `GET /api/stream/prices`

`snapshot` comes first, once:

```json
{
  "attribution": "Powered by CoinGecko API",
  "status": { "source": "websocket", "connected": true },
  "prices": [{ "mint": "<mint>", "priceUsd": 187.25, "change24hPct": -1.5, "ts": 1765267200000 }]
}
```

`prices` holds the last known price of each requested mint (it can be empty). Mints without one
get a `price` event as soon as the server has it.

`price`, only when a value changed:

```json
{
  "mint": "<mint>",
  "priceUsd": 187.25,
  "change24hPct": -1.5,
  "marketCapUsd": 1200000,
  "volume24hUsd": 54000,
  "ts": 1765267200000
}
```

`change24hPct`, `marketCapUsd` and `volume24hUsd` are optional: the REST fallback and seed only
carry `priceUsd`. `ts` is milliseconds since the epoch.

`status`, when the source or its health changes: `{ "source": "websocket" | "fallback",
"connected": boolean }`.

- `websocket`: the CoinGecko stream (paid plans, `COINGECKO_PRO_API_KEY`). Reconnects with capped
  exponential backoff and jitter and re-sends the token list.
- `fallback`: used with a demo key, when the stream is down for more than 5 s, or when CoinGecko
  rejects it (auth or plan). One shared server-side refresher reads
  `/onchain/simple/networks/solana/token_price` every 15 s for the union of subscribed mints and
  pushes changes only. A rejected stream is retried after 10 minutes; once it is back, the
  refresher stops.

### `GET /api/stream/safety`

`safety` carries a `TokenSafetyReport` (same shape as `/api/rwa/tokens/{mint}/safety`). The first
event is the current report. Later events come when the mint account changes and when the clock
crosses a Scaled UI multiplier boundary (window opens at `effectiveTs - 900`, the multiplier
switches at `effectiveTs`, the window closes one second after `effectiveTs + 900`), so `canTrade`
flips are pushed on time. A report is only pushed when it differs from the previous one.

### Deployment

- Long-lived SSE needs a long-running Node server: the Docker image (`next start`). Upstream
  connections live in that process.
- On Vercel serverless, the function duration caps each stream. `EventSource` reconnects on its
  own (after the `retry` delay) and gets a fresh `snapshot`, so clients see a short gap, not an
  error. Each instance opens its own upstream connection.
- Proxies must not buffer `text/event-stream` (`X-Accel-Buffering: no` covers nginx).
- `COINGECKO_WS_URL` (default `wss://stream.coingecko.com/v1`) and `SOLANA_WS_URL` (default:
  derived from `SOLANA_RPC_URL` by web3.js; used only by the `subscribe` safety transport)
  override the upstream WebSocket endpoints.

## Commands (Command Feed)

Spec: `packages/docs/technical-specification.md` §8. Code: `src/server/commands/*`.

`GET /api/stream/commands[?wallet=<address>]` (SSE). Events:

- `snapshot`: `{ commands: Command[], attribution: "Powered by CoinGecko API" }`, first event,
  ranked best first (at most 5).
- `upsert`: `{ command: Command }`, a new or changed command (same `id` replaces).
- `remove`: `{ id: string, reason: string }`. `reason` is `TRIGGER_GONE`, `TOKEN_BLOCKED`,
  `NO_REFERENCE`, `TOKEN_MISSING`, `MARKET_OPEN` (the NYSE regular session started: buy and gap
  commands leave at once) or `RANKED_OUT` (higher-ranked commands took its slot).
- Same headers, heartbeats, `retry` hint and cleanup as the other streams.
- `wallet` is optional. When present it must be a base58 Solana address, else `400 BAD_REQUEST`
  (JSON, before any stream starts). With a wallet the connection gets a personal feed: the same
  rules plus the wallet's holdings (`take_profit`, held-token safety alerts ranked first).

```ts
interface Command {
  id: string; // `${type}:${assetId}:${mint}`
  type: 'buy_below_reference' | 'off_hours_gap' | 'safety_alert' | 'take_profit';
  assetId: string; // CoinGecko RWA id, e.g. "nvidia"
  assetName: string;
  assetImage: string | null; // https logo of the asset (CoinGecko RWA image), null when unknown
  token: { mint: string; symbol: string; issuerId: string | null }; // symbol: "NVDAx", "NVDAon", "NBIS"
  title: string; // plain-language sentence built from a template
  action: { kind: 'buy' | 'sell' | 'view'; suggestedAmountUsd?: string };
  metrics: {
    priceUsd: number | null;
    referenceCloseUsd: number | null;
    referenceDate: string | null; // YYYY-MM-DD of the NYSE close
    premiumPct: number | null;
    reserveUsd: number | null;
    session: 'REGULAR' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';
    // buy_below_reference only (absent on other types), spec §8.6:
    maxSizeUsd?: number | null; // largest order with estimated impact ≤ 0.5%, rounded down
    impactAt20Pct?: number | null; // estimated impact in percent of the $20 suggested order
    confidence?: {
      level: 'rare' | 'uncommon' | 'common'; // sigma ≥ 2, ≥ 1, else
      sigma: number; // (mean − today) / std of the daily premium: σ deeper than usual
      percentile: number; // 0–100: share of past sessions with a smaller discount
      sessions: number; // aligned daily sessions, at least 10
      meanPremiumPct: number;
      stdPremiumPct: number;
    } | null; // null: under 10 sessions, flat history, no Marketstack key or a failed load
  };
  severity: 'info' | 'opportunity' | 'warning';
  updatedAt: string; // ISO
}
```

Buy signals (spec §8.6): `maxSizeUsd` and `impactAt20Pct` come from the token's DEX reserve
`R` with a constant-product estimate, `impact(x) = x / (R/2 + x)`; no extra upstream call.
`confidence` compares today's premium with the token's daily premiums over about 21 NYSE
sessions: GeckoTerminal daily OHLCV of the token's deepest pool
(`/onchain/networks/solana/tokens/{mint}/pools`, then `/pools/{pool}/ohlcv/day`) against daily NYSE closes from one batched
Marketstack `GET /v2/eod` request for every ticker, cached until the next end-of-day bar. The hub
loads each deep token's history once per UTC day (1 h retry after a failure), not per tick; a
change of these fields is an `upsert` like any other metric. Ranking uses `confidence.sigma` only
to break exact score ties. `confidence` is always null unless the server sets
`MARKETSTACK_HISTORY=true`: Marketstack counts each ticker as one request.

How the server builds the feed (one command hub per process, started by the first stream client
and stopped when the last one leaves):

- Watchlist: the top 20 stocks and ETFs by tokenized market cap (`/rwas/markets`,
  `market_cap_desc`) with at least one Solana token (`/rwas/{id}`), at most 60 assets scanned.
  The asset logo (`assetImage`) is the `/rwas/{id}` image (`small`, then `thumb`, then `large`),
  else the `/rwas/markets` row's `image`, https only; a change of logo is an `upsert`.
  Refreshed every 60 s together with the token prices and DEX reserves
  (`/onchain/simple/.../token_price`, `include_total_reserve_in_usd`) and the reference closes.
- Prices: live from the shared price hub (CoinGecko WebSocket or its REST fallback).
- Reference: the asset's NYSE close from the reference adapter, one batched Marketstack request,
  ticker = uppercase CoinGecko symbol. Only end-of-day closes (`priceKind: "eod_close"`) count,
  because titles name the value "the NYSE close of {date}". With a live feed (Finnhub,
  commercial) or a failed or unknown ticker the asset has no reference, so no buy or off-hours
  commands.
- Safety: live from the shared safety hub (one batched read per `SOLANA_SAFETY_POLL_MS` by
  default) for up to 40 display-eligible tokens (reserve at least $25,000), deepest reserve first;
  every other token is re-read every 5 minutes.
- Session: re-classified on every evaluation and at least every minute. `buy_below_reference`
  and `off_hours_gap` only run outside the regular session (`PRE_MARKET`, `AFTER_HOURS`,
  `CLOSED`): the reference is the previous close, which is only the latest stock price while the
  NYSE is closed. `off_hours_gap` covers premiums only (a discount is a buy command), so an asset
  never gets both. `safety_alert` and `take_profit` run in every session. Spec §8.3 "Sessions".
- Token symbols: normalized once with `displayTokenSymbol` (`@reiy/core`) when the watchlist is
  built, so commands, `prepare` and `GET /api/rwa/watchlist` agree: xStocks `NVDAx`, Ondo
  `NVDAon`, others uppercase.
- Every input change triggers one evaluation after a 250 ms debounce.
- Wallet feeds: balances and PnL (`networks=solana`, the cached wallet keys that
  `POST /api/swap/execute` invalidates) refreshed every 60 s; unrealized PnL uses the live price
  against `average_buy_price_usd`. At most 200 wallets have a personal feed at once; further
  wallets get the shared feed.

Devnet demo asset (hackathon only, off unless `DEMO_ASSET_MINT` is set): every evaluation also
gets the asset `reiy-demo`, "Reiy Demo Stock (devnet)", with one token `DEMOx` (issuer
`reiy-demo`) whose mint is a Token-2022 mint the team controls on devnet. Its price
(`DEMO_ASSET_PRICE_USD`, default 99), reserve ($1,000,000) and reference close
(`DEMO_ASSET_REFERENCE_USD`, default 100, dated with the latest published NYSE close) are fixed,
so it shows a `buy_below_reference` command outside the NYSE regular session; its safety report is live from a second safety hub
on a devnet connection (`SOLANA_DEVNET_RPC_URL`, `SOLANA_DEVNET_WS_URL`, `accountSubscribe`).
Pausing the mint turns the command into `safety_alert` ("DEMOx is paused by its issuer — trading
is blocked") one debounce after the account change; resuming brings the buy back (the alert
leaves after its minimum display time). Its commands rank before every other command and always
take a slot (core `featuredAssetIds`), so the feed still holds at most 5. The demo mint is never
priced through CoinGecko, never read on mainnet, and appears in no other route. `prepare` refuses
any `reiy-demo` command with `400 BAD_REQUEST` ("This is a devnet demo token; it cannot be
bought.") before any upstream call.

`POST /api/commands/prepare`

```json
{ "commandId": "buy_below_reference:nvidia:Xsc9…", "amount": "20", "taker": "<wallet>" }
```

- Strict body. `amount` is USDC with the `POST /api/swap/quote` amount rules and is required for
  buy commands. Sell commands ignore it: they always sell half of the position.
- `400 BAD_REQUEST`: invalid body or command id, a command of the devnet demo asset
  (`reiy-demo`), a `view` command (`off_hours_gap`, `safety_alert`: nothing to prepare), a buy
  without `amount`, a sell of a position too small to halve.
- The command is re-checked against fresh data: the hub's snapshot of the asset when the hub runs
  and watches it, else a fresh REST snapshot; every token of the asset goes through the
  Token2022SafetyGuard again (fresh RPC read). Exit thresholds apply (`isCommandStillValid`).
- `409 COMMAND_STALE` when it no longer holds:
  `details: { reason, current: Command | null, attribution }`. `reason` is `TRIGGER_GONE`,
  `TOKEN_BLOCKED`, `NO_REFERENCE`, `TOKEN_MISSING` or `MARKET_OPEN` (a buy or gap command during
  the NYSE regular session); `current` is the command rebuilt from the
  fresh data (`null` when the token is gone, or for a `take_profit` without a known PnL).
- Buy (`buy_below_reference`): quotes the command's token and the best other display-eligible
  token of the asset with Jupiter `/order` for the same USDC amount, in parallel (no
  `slippageBps`, referral or `excludeRouters`: the order is executed through
  `POST /api/swap/execute`), and returns the order of the token that yields the most shares
  (`chooseBestQuote`, normalised by decimals and active multiplier).
- Sell (`take_profit`): sells half of the raw balance of the taker's associated token account
  (bigint, rounded down, never above the balance) through the swap sell path.
- `200`:

```ts
interface CommandPrepareData extends SwapQuoteData {
  // SwapQuoteData: the POST /api/swap/quote body (requestId, transaction, inAmount, ...).
  commandId: string;
  chosen: {
    mint: string;
    symbol: string;
    issuerId: string | null;
    shares: string; // displayed shares bought (buy) or sold (sell), rounded down
    outAmount: string; // Jupiter outAmount, raw
  };
  alternatives: {
    mint: string;
    symbol: string;
    issuerId: string | null;
    shares: string | null;
    chosenAdvantagePct: number | null; // % more shares the chosen token gives
    skipReason: 'ORDER_NOT_BUILDABLE' | 'QUOTE_FAILED' | null;
  }[]; // empty for sells
  explanation: string | null; // e.g. "NVDAx gives 0.4% more NVIDIA shares than NVDAon for $20 after fees."; null for sells
}
```

- Otherwise the `POST /api/swap/quote` rules: `409 TRADE_BLOCKED`, `422 ORDER_NOT_BUILDABLE`
  (no candidate could be built; the command token's reason), `429`/`502`. The wallet checks
  apply too: a buy reads the USDC balance once, before any quote (`INSUFFICIENT_FUNDS`, no
  Jupiter call); a sell of an empty account is `INSUFFICIENT_FUNDS`; a chosen order that is not
  gasless needs 0.005 SOL (`INSUFFICIENT_SOL_FOR_GAS`).
- Geofenced like swap: `451 GEO_BLOCKED` from the US (see "Geofencing").

# Reiy Finance BFF API

The BFF is the only caller of CoinGecko, Jupiter, Finnhub and the Solana RPC. All keys stay on the
server. This file is the contract between the route handlers, the end-to-end tests and the future
frontend.

## Conventions

- JSON in and out. Success bodies are `{ "data": ... }`.
- Errors are `{ "error": { "code": string, "message": string, "details"?: unknown } }`:

  | Status | `code`                | When                                                                |
  | ------ | --------------------- | ------------------------------------------------------------------- |
  | 400    | `BAD_REQUEST`         | Invalid params or body, invalid address, invalid symbol             |
  | 404    | `NOT_FOUND`           | Unknown mint account, unknown symbol, unknown RWA                   |
  | 409    | `TRADE_BLOCKED`       | Token2022SafetyGuard blocked the trade (`details.blockReason`)      |
  | 422    | `ORDER_NOT_BUILDABLE` | Jupiter quoted but returned no transaction (`details.reason`, code) |
  | 451    | `GEO_BLOCKED`         | Swap or Actions request from the United States                      |
  | 429    | `RATE_LIMITED`        | An upstream API rate-limited us                                     |
  | 502    | `UPSTREAM_ERROR`      | An upstream API failed                                              |
  | 500    | `CONFIG_ERROR`        | Server env is invalid (message stays generic)                       |
  | 500    | `INTERNAL_ERROR`      | Anything else (message stays generic)                               |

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
| `GET /api/rwa/assets/{id}`                                            | `/rwas/{id}`                          | adds `solanaTokens` (tokens with a Solana mint) |
| `GET /api/rwa/assets/{id}/tickers?order&issuer_ids&exchange_ids&page` | `/rwas/{id}/tickers`                  | `depth=true` always                             |
| `GET /api/rwa/assets/{id}/chart?days&interval`                        | `/rwas/{id}/market_chart`             | `days` 1..365 or `max`, default 1               |
| `GET /api/rwa/tokens/{mint}/safety`                                   | Solana RPC                            | `TokenSafetyReport`, never cached               |
| `GET /api/rwa/tokens/{mint}/info`                                     | `/onchain/.../tokens/{mint}/info`     | attribution                                     |
| `GET /api/rwa/tokens/{mint}/holders`                                  | `/onchain/.../top_holders`            | attribution, 40 holders                         |
| `GET /api/rwa/tokens/prices?mints=a,b,c`                              | `/onchain/simple/.../token_price`     | up to 100 mints, attribution                    |
| `GET /api/rwa/wallets/{address}/balances`                             | `/onchain/wallets/{address}/balances` | `networks=solana` only, attribution             |
| `GET /api/rwa/wallets/{address}/pnl`                                  | `/onchain/wallets/{address}/pnl`      | `networks=solana` only, attribution             |

## Reference price

`GET /api/reference-price/{symbol}` → `{ data: ReferencePriceQuote }`. Symbol is a US ticker such
as `NVDA`.

## Swap: `/api/swap/*`

All amounts in requests are decimal strings in UI units. USDC is the quote asset for every issuer in
the MVP, so the Ondo USDC-only rule always holds.

`POST /api/swap/quote`

```json
{ "issuer": "xstocks", "side": "buy", "rwaMint": "<mint>", "amount": "25", "taker": "<wallet>" }
```

- `side: "buy"`: USDC → `rwaMint`, `amount` in USDC (6 decimals).
- `side: "sell"`: `rwaMint` → USDC, `amount` in displayed RWA units (at most the mint's decimals
  places). The BFF reads the raw balance of the taker's associated token account (the only account
  Jupiter spends from; a frozen ATA counts as 0) and computes the raw amount with
  `computeSafeSellRawAmount` (Scaled UI multiplier, capped at that balance). A zero balance is
  `400 BAD_REQUEST`. An amount above the balance is capped silently; `inAmount` shows the result.
- The RWA mint goes through the Token2022SafetyGuard first. Blocked → `409 TRADE_BLOCKED`.
- `enforceIssuerPairConstraints` runs on the final params.
- Jupiter returns no transaction → `422 ORDER_NOT_BUILDABLE` with `details: { reason, code }`.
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
  CoinGecko asset image.
  - `400`: invalid asset id or mint, or a mint that is not one of the asset's Solana tokens.
  - `404`: unknown asset. `429`/`502`: upstream failure.
  - A blocked mint still answers `200` with `disabled: true` and the reason in `error.message`.
- `POST /api/actions/rwa/{assetId}?mint={MINT}&amount={USDC}` with `{ "account": "<wallet>" }` →
  `ActionPostResponse` `{ type: "transaction", transaction, message }` with the unsigned Jupiter
  transaction (buy only, USDC input, no referral, no `slippageBps`).
  - `400`: bad amount (must be `> 0`, `<= 10000`, at most 6 decimals, no sign or exponent), bad
    account, non-JSON body, or a mint that is not one of the asset's Solana tokens.
  - `403`: the mint is blocked by the safety guard. `404`: unknown asset.
  - `422`: Jupiter returned no transaction (for example below the gasless minimum).
  - `429`/`502`: upstream failure.
- Actions responses use the Actions error shape `{ "message": string }` instead of the BFF error
  body, carry `Cache-Control: no-store` and always carry the Actions CORS headers (including on 451).

## Geofencing

`src/middleware.ts` returns `451` for `/api/swap/*` and `/api/actions/*` when
`x-vercel-ip-country` is `US` (any case). Swap routes get `{ error: { code: "GEO_BLOCKED" } }`;
Actions routes get the Actions error shape and CORS headers. `OPTIONS` preflights pass through so
Blink clients see a readable 451 on the real request instead of an opaque CORS failure. A missing
header is not blocked.

# TECHNICAL SPECIFICATION

**Project:** Reiy Finance — commands, trading and analytics for tokenized US stocks on Solana
**Version:** v2026.12 (Production & Hackathon Architecture)
**Core stack:** Next.js 15 (App Router BFF), TypeScript 5.x, Upstash Redis, @solana/kit & @solana/spl-token, @solana/actions, Jupiter Swap V2 API, CoinGecko Pro/Analyst API, Solana MCP Server & CoinGecko MCP Server.

---

## 1. System Architecture & Dual-MCP Integration (Model Context Protocol)

The system uses a Stateless Backend-for-Frontend (BFF) model combined with a Dual-MCP Architecture (Solana MCP Server and CoinGecko MCP Server used together). This normalizes multi-source data and verifies transactions before signing.

### 1.1. Data Flow Diagram & Connectivity Layer

```
[Client Browser / Embedded Wallet (Privy) / External Wallet (Phantom/Solflare)]
       │
       ├──► GET /api/rwa/* (Screener, Market Chart, Token Safety, Wallet PnL)
       ├──► POST /api/swap/quote & /api/swap/execute (Jupiter Swap V2 Gasless)
       └──► GET/POST /api/actions/rwa/[assetId] (Solana Actions / Blinks)
       │
       ▼
[Next.js 15 BFF Edge & Node Runtime + Upstash Redis Cache]
       │
       ├──► Geo-IP Middleware (blocks swap execution from the United States - US Geofencing)
       ├──► Token2022SafetyGuard (@solana/kit + @solana/spl-token + Solana RPC, QuickNode)
       ├──► CoinGecko RWA & Onchain Adapter (PRO_API_KEY / DEMO_API_KEY)
       ├──► Jupiter Swap V2 Meta-Aggregator (Metis + JupiterZ RFQ + Dflow + OKX)
       └──► ReferencePriceAdapter (Finnhub Free MVP <-> Pyth Pro / Massive Commercial)
```

### 1.2. Dual-MCP Server Configuration for Development & Automated Testing

So that AI agents and IDEs (Cursor, Claude Code) can query Solana's official documentation and real market data from CoinGecko directly during construction and regression testing, configure the `.mcp.json` file at the project root as follows:

```json
{
  "mcpServers": {
    "solana-dev-mcp": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.solana.com/mcp"],
      "description": "Solana Official MCP: queries Solana docs, Token-2022 Extensions, @solana/kit and Solana Actions/Blinks"
    },
    "coingecko-mcp": {
      "command": "npx",
      "args": ["-y", "@coingecko/coingecko-mcp"],
      "env": {
        "COINGECKO_PRO_API_KEY": "${COINGECKO_PRO_API_KEY}",
        "COINGECKO_ENVIRONMENT": "pro"
      },
      "description": "CoinGecko Official MCP: retrieves schemas and live data from /rwas/*, /onchain/* (GeckoTerminal) and /onchain/wallets/*"
    }
  }
}
```

The technical role of each MCP server in the system:

**Solana MCP** (`https://mcp.solana.com/mcp`):

- Provides the tools `Solana_Expert__Ask_For_Help` and `Solana_Documentation_Search` to verify the byte layout of Token-2022 extensions (ScaledUiAmountConfig, PausableConfig, PermanentDelegate, TransferHook) against the latest `@solana/spl-token` release.
- Validates the transaction version standard (VersionedTransaction v0) and the CORS header specification for Solana Actions v2.

**CoinGecko MCP** (`@coingecko/coingecko-mcp`):

- Validates the response structure (JSON Schema) of the new `/api/v3/rwas/*` endpoint group (launched late 2026) and the `/api/v3/onchain/wallets/{address}/*` group.
- Tests the `networks=solana` filter to prevent HTTP 400 Bad Request errors when querying wallet portfolios.

---

## 2. Solana Token-2022 Specification & Safety Shield (Token2022SafetyGuard)

According to the official Solana documentation (SPL Token-2022 Program ID: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`), tokenized stocks such as xStocks (Backed) use Token-2022 to run traditional securities operations: stock splits, dividend reinvestment, emergency trading suspension, and recalls under legal requests.

### 2.1. Analysis of the 4 Critical Token Extensions

| Extension          | Type Enum (`@solana/spl-token`)   | Economic & Technical Impact                                                                                                                                                                                                               | Mandatory Rule at Reiy Finance                                                                                                                                        |
| ------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scaled UI Amount   | `ExtensionType.ScaledUiAmount`    | The Mint account stores a `multiplier` (f64) field plus `newMultiplier` and `newMultiplierEffectiveTimestamp`. The displayed balance is `raw_amount * active_multiplier`, but the stored on-chain balance (`raw_amount`) does not change. | Every `amount` parameter sent to Jupiter Swap V2 must be computed in Raw Base Units (`<= raw_balance`). Never use the multiplied balance as the cap for a sell order. |
| Pausable           | `ExtensionType.Pausable`          | The Mint account holds a boolean `paused` state. When `paused === true`, every Transfer, MintTo and Burn fails at the Solana runtime.                                                                                                     | Check the state live via RPC before building a transaction. If `paused === true`, disable the Buy/Sell buttons and show the error code `MINT_PAUSED_BY_ISSUER`.       |
| Permanent Delegate | `ExtensionType.PermanentDelegate` | Grants a permanent delegate address controlled by the issuer the right to transfer or burn tokens from any token account without the holder's signature.                                                                                  | Must display a transparency badge disclosing issuer control in the token details panel.                                                                               |
| Transfer Hook      | `ExtensionType.TransferHook`      | Calls a whitelist/blacklist (KYC/AML) verification program on every token transfer.                                                                                                                                                       | Pass all required auxiliary accounts (`extraAccountMetaList`) through the Jupiter router. Direct peer-to-peer transfers that bypass the router are prohibited.        |

### 2.2. Calculation Algorithm & Transaction Amount Checks (TypeScript Implementation)

```typescript
import { createSolanaRpc, address } from '@solana/kit';
import {
  TOKEN_2022_PROGRAM_ID,
  getMint,
  getScaledUiAmountConfig,
  getPausableConfig,
  getPermanentDelegate,
  getTransferHook,
} from '@solana/spl-token';
import { Connection, PublicKey } from '@solana/web3.js';

export interface TokenSafetyReport {
  mint: string;
  isToken2022: boolean;
  decimals: number;
  isPaused: boolean;
  inMultiplierTransitionWindow: boolean;
  activeMultiplier: number;
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
  canTrade: boolean;
  blockReason?: 'MINT_PAUSED_BY_ISSUER' | 'MULTIPLIER_TRANSITION_WINDOW';
}

const MULTIPLIER_GUARD_WINDOW_SEC = 15 * 60; // Lock buying ±15 minutes around a multiplier change

export async function inspectRwaMintSafety(
  rpcUrl: string,
  mintAddress: string,
): Promise<TokenSafetyReport> {
  const connection = new Connection(rpcUrl, 'confirmed');
  const mintPubkey = new PublicKey(mintAddress);
  const accountInfo = await connection.getAccountInfo(mintPubkey);

  if (!accountInfo) {
    throw new Error(`Mint account not found: ${mintAddress}`);
  }

  const isToken2022 = accountInfo.owner.equals(TOKEN_2022_PROGRAM_ID);
  if (!isToken2022) {
    const legacyMint = await getMint(connection, mintPubkey);
    return {
      mint: mintAddress,
      isToken2022: false,
      decimals: legacyMint.decimals,
      isPaused: false,
      inMultiplierTransitionWindow: false,
      activeMultiplier: 1,
      permanentDelegate: null,
      transferHookProgramId: null,
      canTrade: true,
    };
  }

  const mint = await getMint(connection, mintPubkey, 'confirmed', TOKEN_2022_PROGRAM_ID);
  const nowSec = Math.floor(Date.now() / 1000);

  // 1. Check Pausable extension
  const pausable = getPausableConfig(mint);
  const isPaused = Boolean(pausable?.paused);

  // 2. Check Scaled UI Amount extension
  const scaledConfig = getScaledUiAmountConfig(mint);
  let activeMultiplier = 1;
  let inMultiplierTransitionWindow = false;

  if (scaledConfig) {
    const effectiveTs = Number(scaledConfig.newMultiplierEffectiveTimestamp);
    activeMultiplier = nowSec >= effectiveTs ? scaledConfig.newMultiplier : scaledConfig.multiplier;

    if (effectiveTs > 0 && Math.abs(nowSec - effectiveTs) <= MULTIPLIER_GUARD_WINDOW_SEC) {
      inMultiplierTransitionWindow = true;
    }
  }

  // 3. Check Permanent Delegate & Transfer Hook
  const permDelegate = getPermanentDelegate(mint);
  const transferHook = getTransferHook(mint);

  let blockReason: TokenSafetyReport['blockReason'];
  if (isPaused) {
    blockReason = 'MINT_PAUSED_BY_ISSUER';
  } else if (inMultiplierTransitionWindow) {
    blockReason = 'MULTIPLIER_TRANSITION_WINDOW';
  }

  return {
    mint: mintAddress,
    isToken2022: true,
    decimals: mint.decimals,
    isPaused,
    inMultiplierTransitionWindow,
    activeMultiplier,
    permanentDelegate: permDelegate?.delegate ? permDelegate.delegate.toBase58() : null,
    transferHookProgramId: transferHook?.programId ? transferHook.programId.toBase58() : null,
    canTrade: !blockReason,
    blockReason,
  };
}

/**
 * Invariant: compute the raw amount (atomic units) sent to Jupiter.
 * Always capped by the actual on-chain raw balance.
 */
export function computeSafeSellRawAmount(params: {
  desiredUiAmount: number;
  rawBalance: bigint;
  decimals: number;
  activeMultiplier: number;
}): bigint {
  const scaleFactor = 10 ** params.decimals;
  const estimatedRaw = BigInt(
    Math.floor((params.desiredUiAmount / params.activeMultiplier) * scaleFactor),
  );
  return estimatedRaw > params.rawBalance ? params.rawBalance : estimatedRaw;
}
```

### 2.3. Live Safety for Display (Safety Hub)

Safety-first stays the rule for trades: `prepare`, `quote` and the Actions POST read the mint
fresh (`getAccountInfo`) and run the guard before they build anything. The safety hub only feeds
what clients see: `GET /api/stream/safety` and the Command Feed.

- One safety hub per server process, shared by every client. On mainnet it reads mints by
  **polling** (`SOLANA_SAFETY_TRANSPORT=poll`, the default): one shared timer reads every watched
  mint with `getMultipleAccountsInfo` (at most 100 mints per request, or the smaller cap an RPC plan reports, such as 5 on QuickNode's free plan) every
  `SOLANA_SAFETY_POLL_MS` (default 10000, minimum 2000), and pushes a `safety` event only when a
  report changes. A new mint is read within about 50 ms (mints arriving together share one read;
  reads start at least 1 s apart). Multiplier window boundaries flip `canTrade` on time from a
  local timer, without a read. On an RPC failure the hub keeps each mint's last report, logs, and
  doubles the interval up to 60 s; the first success resets it. 40 mints cost 6 requests per
  minute.
- `SOLANA_SAFETY_TRANSPORT=subscribe` uses one `accountSubscribe` per mint instead, for paid RPC
  plans with WebSocket headroom. Risk: `@solana/web3.js` 1.x re-sends a failed subscribe at once,
  forever (`Connection._updateSubscriptions`). On a rate-limited plan one
  `-32007 15/second request limit reached` became a storm of about 1,000 requests per second for
  3 mints, which also starved the HTTP reads (production, 2026-12-10). The BFF therefore wraps the
  connection's WebSocket so failed subscribes back off (1 s doubling to 60 s).
- The devnet demo hub (`DEMO_ASSET_MINT`) always subscribes, so a live pause shows at once. It
  watches one mint and has the same backoff.

---

## 3. CoinGecko API Integration Specification (RWA, Onchain & Wallets)

All requests to CoinGecko are made from the BFF layer through `@reiy/coingecko`. Each request sends the `x-cg-pro-api-key` header (or `x-cg-demo-api-key` with a demo key) and passes through the Redis cache.

Endpoint shapes below follow CoinGecko's official API reference (checked through the CoinGecko MCP `search_docs` tool, December 2026). Minimum plan tiers are carried over from the original draft and still need confirmation against CoinGecko's pricing page.

### 3.1. CoinGecko RWA Endpoints (`/api/v3/rwas/*`)

**`GET /api/v3/rwas/list`** (Redis TTL: 900s)

- Purpose: Retrieve the catalog of RWA assets to build the search index and map `rwa_id` values (e.g. `nvidia`, `spdr-s-p-500-etf`).
- Parameters: `asset_type` (`stock`, `commodity`, `etf`).
- Response: `{ id, asset_type, name, symbol }[]`.

**`GET /api/v3/rwas/issuers/list`** (Redis TTL: 900s)

- Purpose: List the issuers (xStocks, Ondo, ...) for the screener's issuer filter.
- Response: `{ id, name }[]`. The `id` feeds the `issuer` param of `/rwas/markets` and `issuer_ids` of `/rwas/{id}/tickers`.

**`GET /api/v3/rwas/issuers/{id}`** (Redis TTL: 300s)

- Purpose: Issuer-level market cap, 24h volume and token list.
- Response: `{ id, name, market_cap, market_cap_change_24h, volume_24h, updated_at, image?, tokens?: { id, name, symbol, platforms }[] }`.
- The BFF uses it for issuer logos only: `/api/rwa/issuers/{id}` returns `{ id, name, image }` (the `small` logo), because the token list is large (907 tokens for `xstocks-ecosystem` on 2026-12-10) and the UI only needs the badge.

**`GET /api/v3/rwas/markets`** (Redis TTL: 60s)

- Purpose: Provide data for the unified Multi-Issuer Screener table.
- Parameters: `asset_type`, `ids`, `issuer`, `names`, `symbols`, `order` (`market_cap_desc`, `volume_desc`, ...), `page`, `per_page` (1–250, API default 100), `price_change_percentage`, `sparkline`, `precision`.
- The BFF sends `per_page=250`.
- Prices are in USD. The endpoint has no `vs_currency` and no `include_non_tokenized` parameter.
- Market fields live under `tokenized_market_data` (`current_price`, `market_cap`, `total_volume`, `price_change_percentage_24h`, ...).

**`GET /api/v3/rwas/{id}`** (Redis TTL: 60s)

- Purpose: Retrieve detailed data for one asset, including all issued multi-chain tokens.
- `image` (`thumb`, `small`, `large`) is the logo of one of the asset's tokens, not necessarily of the underlying company: on 2026-12-10 NVIDIA's was the bStocks NVDAb logo. `/rwas/markets` returns one `image` string (the `large` logo of the token with the largest market cap). The Command Feed and the UI show it as the asset logo.
- Parameters sent by the BFF: `tokens=true`, `tokenized_market_data=true`, `perps_market_data=true` (`sparkline` is also available).
- Each entry of `tokens[]` has `id`, `name`, `symbol`, `issuer_details { id, name }`, `perps_market_data` and a `platforms` object keyed by platform id.
- BFF filtering logic: keep tokens whose `platforms` object has a `solana` entry; that entry holds the Solana mint. There is no `network` field on tokens.

**`GET /api/v3/rwas/{id}/tickers`** (Redis TTL: 60s, requires Basic+ plan)

- Purpose: Compare liquidity and slippage between Solana DEXs and centralized exchanges (CEX).
- Parameters: `depth` (adds `cost_to_move_up_usd` and `cost_to_move_down_usd` at a 2% band), `order` (`volume_desc`, `volume_asc`, `last_traded_at_desc`, `last_traded_at_asc`), `exchange_ids`, `issuer_ids`, `dex_pair_format` (`contract_address`, `symbol`), `page`.
- The BFF sends `depth=true` and `order=volume_desc`. There is no `include_exchange_logo` parameter: `market.logo` is always in the response.

**`GET /api/v3/rwas/{id}/market_chart`** (Redis TTL: 60s for `days=1`, 900s otherwise, requires Basic+ plan)

- Purpose: Chart historical price compared with the US session price (stock data archived from 01/07/2025).
- Parameters: `days` (any integer or `max`), `interval` (`5m`, `hourly`, `daily`; leave empty for automatic granularity), `precision`. There is no `vs_currency` parameter; values are in USD.
- Response: `tokenized_prices`, `tokenized_market_caps` and `tokenized_total_volumes`, each a list of `[unix_ms, value]` points.

### 3.2. CoinGecko Onchain (GeckoTerminal) & Solana Wallets Endpoints

| Endpoint                                                             | Minimum plan | Redis TTL | Technical Constraints & Error Handling                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | ------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v3/onchain/simple/networks/solana/token_price/{addresses}` | Demo+        | 15s       | Comma-separated mint addresses. The BFF sends at most 30 per request and splits larger lists. Send `include_total_reserve_in_usd=true` to get total Solana DEX liquidity. Response maps are keyed by address under `data.attributes` (`token_prices`, `total_reserve_in_usd`). |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/info`          | Demo+        | 300s      | Check `gt_score` (with `gt_score_details`), `gt_verified`, `mint_authority`, `freeze_authority` and `is_honeypot` (boolean or string).                                                                                                                                         |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders`   | Analyst+     | 600s      | The API returns 10 holders unless `holders` is set (any integer or `max`). The BFF sends `holders=40`, the Solana maximum. Show each holder's `label` (e.g. `Liquidity Pool`, `Issuer Treasury`); `include_pnl_details=true` adds per-holder PnL.                              |
| `GET /api/v3/onchain/wallets/{address}/balances`                     | Analyst+     | 30s       | **HARD RULE:** `networks=solana` is mandatory. Never mix EVM networks in the same call, because the API returns HTTP 400 Bad Request. The BFF sends `per_page=100`. If an item's `balance` is `null` (new tokens), use `balance_raw / 10^decimals`.                            |
| `GET /api/v3/onchain/wallets/{address}/pnl`                          | Analyst+     | 60s       | **HARD RULE:** `networks=solana` is mandatory. Returns `total_realized_pnl_usd`, `total_unrealized_pnl_usd` and `token_stats[]`. There is no single cost-basis field: use `average_buy_price_usd` and `average_sell_price_usd` per token.                                      |

**Mandatory Attribution Requirement:** Every page that displays onchain price data, pool charts or holder lists from the `/onchain/*` group shows the GeckoTerminal logo and the text **"Powered by CoinGecko API"**. Product decision (2026-12-10): the attribution sits once in the site footer, which is on every page, instead of next to each data block. BFF responses keep their `attribution` field. Needs live confirmation: that CoinGecko's attribution guidelines accept a site-wide footer placement.

### 3.3. Live Confirmation (2026-12-09, pro key)

Checked against the live API with the team's pro key:

| Point                                              | Result                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Solana entry in `platforms` on `/rwas/{id}` tokens | A plain mint string under the key `solana` (e.g. NVDAx `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`, NVDAon `gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo`).                                                                                                    |
| Issuer ids                                         | `xstocks-ecosystem`, `ondo-tokenized-assets`, `tessera-tokenized-pre-ipo-assets` (34 issuers in total; no Oro).                                                                                                                                                 |
| `holders=40` on Solana                             | Accepted; returns 40 holders. `label` can be `null`.                                                                                                                                                                                                            |
| `token_price` address limit                        | 100 distinct Solana mints in one request return HTTP 200. The BFF keeps chunks of 30 to stay well inside the limit. Tokens without a pool are left out of the result.                                                                                           |
| Token info authorities                             | `mint_authority` / `freeze_authority` are `"yes"`, `"no"` or `null`, not addresses. `is_honeypot` can be the string `"unknown"`.                                                                                                                                |
| Wallet balances / PnL                              | Work on our plan with `networks=solana`. Mixing `solana,eth` returns HTTP 400 ("Request one chain family at a time"). `balance` was never `null` in the sample; the `balance_raw` fallback stays as a guard. PnL `unrealized_pnl_usd` can be `null` per token.  |
| WebSocket `OnchainSimpleTokenPrice`                | Works on our plan. See §1 of the stream module (`packages/coingecko/src/stream-protocol.ts`): banner `code 3000`, `welcome`, `confirm_subscription`, per-token `code 2000` acks, bare updates with `t` in seconds and `v` as 24h volume, JSON pings every 10 s. |

Still open: the minimum plan for each endpoint, and the exact WebSocket auth/plan error shape.

Images (checked 2026-12-10 against docs.coingecko.com and the keyless public API, not the pro
key): RWA and issuer logos are on `coin-images.coingecko.com` (for example
`categories/images/20712/small/xstock_400x400.jpg` for xStocks), which answers a request that has an
`Origin` header with `access-control-allow-origin: *`, so the UI can load them as WebGL textures.
`assets.coingecko.com` sends no CORS headers, so the 3D coin only textures logos from
`coin-images.coingecko.com` and shows the ticker otherwise. Needs live confirmation with the pro
key: that `/rwas/{id}` and `/rwas/issuers/{id}` return the same image hosts as the keyless API, and
that `coin-images.coingecko.com` keeps sending the CORS header.

Token-2022 facts from mainnet mints:

- NVDAx: extensions MetadataPointer, PermanentDelegate, DefaultAccountState, ScaledUiAmountConfig, PausableConfig, ConfidentialTransferMint, TransferHook and TokenMetadata; 8 decimals.
- NVDAon: the same minus PermanentDelegate; 9 decimals.
- Both carry TransferHook with the all-zero program id, which means no hook is set. The safety report shows `transferHookProgramId: null` for them.

Jupiter facts from the live API:

- Keyless requests to `/swap/v2/order` work.
- Ondo stocks route through USDC via JupiterZ RFQ and come back `gasless: true`.

### 3.4. Static Geodata for the Globe Mode

The Command Deck's Globe mode (`apps/web/src/features/globe`) pins each tokenized stock at its
company headquarters. No geodata comes from an API at runtime:

- **Headquarters:** a curated static list keyed by CoinGecko RWA asset id
  (`features/globe/hq-locations.ts`, 24 entries; ids checked against `/rwas/list` on 2026-12-10).
  Companies sit at the principal executive office of their latest annual report, ETFs at their
  listing exchange (SPY at NYSE Arca, QQQ at Nasdaq, both New York). Remote-first companies
  without a headquarters (Coinbase) and ids that would stack on another pin are left out; any
  asset without an entry is still listed, without a pin.
- **Land dots:** Natural Earth 1:110m land polygons (public domain) from the `world-atlas` 2.x
  package (ISC), sampled at build time by `scripts/build-globe-dots.ts` (Fibonacci sphere,
  point-in-polygon) into `apps/web/public/data/globe-dots.json`, served from our own origin.
- **Prices and premiums:** the existing BFF only: `GET /api/rwa/screener` once (60 s cache), the
  Command Feed stream for live prices and premiums vs the NYSE close, and, for the one asset under
  the HUD, `GET /api/rwa/assets/{id}` plus the safety stream. No polling.

Needs live confirmation: that the curated ids keep matching `/rwas/markets` (the globe lists an
id with names only when the screener has no row for it).

---

## 4. Transaction Execution Specification: Jupiter Swap V2 Gasless & Ondo Routing

Reiy Finance uses the Jupiter Swap V2 API (`https://api.jup.ag/swap/v2`) as its sole meta-aggregator router, combining AMM liquidity (Metis), RFQ market making (JupiterZ), Dflow and OKX DEX simultaneously.

### 4.1. Ondo Stocks Pair Enforcement Rule (OndoRoutingGuard)

According to the liquidity specification of Ondo Global Markets on Solana, Ondo stock tokens (such as NVDAon, TSLAon, AAPLon) are routed only directly through the USDC pair (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).

```typescript
export const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export interface SwapQuoteParams {
  issuer: 'xstocks' | 'ondo' | 'tessera' | 'oro';
  inputMint: string;
  outputMint: string;
  rawAmount: string;
  takerAddress: string;
  slippageBps?: number;
}

export function enforceIssuerPairConstraints(params: SwapQuoteParams): SwapQuoteParams {
  if (params.issuer === 'ondo') {
    const isBuyingOndo = params.outputMint !== SOLANA_USDC_MINT;
    if (isBuyingOndo && params.inputMint !== SOLANA_USDC_MINT) {
      return { ...params, inputMint: SOLANA_USDC_MINT };
    }
    if (!isBuyingOndo && params.outputMint !== SOLANA_USDC_MINT) {
      return { ...params, outputMint: SOLANA_USDC_MINT };
    }
  }
  return params;
}
```

### 4.2. Two-Step Order Flow (`/order` → `/execute`) & Automatic Gasless Execution

**Step 1 — Get quote & unsigned transaction (`GET https://api.jup.ag/swap/v2/order`):**

- Main parameters:
  - `inputMint`: Mint address of the asset being sold (e.g. USDC).
  - `outputMint`: Mint address of the RWA asset being bought (e.g. NVDAx or NVDAon).
  - `amount`: Quantity in Raw Base Units (validated by `computeSafeSellRawAmount`).
  - `taker`: User wallet address (Privy Embedded Wallet or Phantom).
  - `referralAccount` & `referralFee`: Platform fee wallet (50 to 255 bps). **Not sent in the MVP** (see the decision below).
- Automatic gasless mechanism: Jupiter pays the network fee when the `taker` holds less than 0.01 SOL and the trade is worth about $10 or more (for example, a new Privy wallet funded only with USDC). Jupiter then takes its cost from the swapped asset, so the top-level `feeBps` exceeds `platformFee.feeBps`. The order response has an explicit `gasless` flag; the BFF also checks `signatureFeePayer !== taker` to show the "0 SOL Gasless" badge. A JupiterZ market maker may pay the fee too, even for takers that hold SOL.
- **Decision (MVP): referral fees are off.** Automatic gasless does not apply when `referralAccount`/`referralFee` are sent, so a referral would block USDC-only wallets. Leave `JUPITER_REFERRAL_ACCOUNT` empty. Revisit after the hackathon: drop the referral only for low-SOL takers, or sponsor fees with an integrator `payer`.
- When Jupiter cannot build a transaction it returns `transaction: ""` with an `errorCode` (for example 2 = not enough SOL for gas, 3 = below the gasless minimum). The BFF returns a clear error and the client must not ask the user to sign. Trades under about $10 from USDC-only wallets hit this case, so the UI must enforce a minimum amount.
- **Wallet funds are checked before any signature.** Jupiter can build a transaction for a wallet that cannot pay for it, and wallets (MetaMask, Phantom, ...) can only show a generic "simulation failed" error for SPL-token failures. So the BFF checks first and answers `422 ORDER_NOT_BUILDABLE` instead of returning a transaction: a buy reads the taker's USDC associated token account (one RPC call, before `/order`; missing, frozen or below the raw amount → `INSUFFICIENT_FUNDS`), a sell with an empty RWA account gets the same reason, and an order the taker pays fees for (not gasless) needs at least 0.005 SOL in the wallet (one `getBalance` call after `/order`; below → `INSUFFICIENT_SOL_FOR_GAS`). 0.005 SOL covers the signature and priority fees plus rent for a new token account.
- The `x-api-key` header is optional: keyless requests work at a lower rate limit.

**Step 2 — Client-side signing & execution (`POST https://api.jup.ag/swap/v2/execute`):**

- Cost: 0 credits (free).
- The user signs the Base64 transaction from Step 1 through the Privy SDK (`signTransaction`) or the Solana Wallet Standard.
- The client sends it to the BFF, and the BFF forwards it to `/swap/v2/execute`:

```json
{
  "signedTransaction": "<BASE64_SIGNED_VERSIONED_TRANSACTION>",
  "requestId": "<REQUEST_ID_FROM_ORDER_RESPONSE>"
}
```

Jupiter automatically manages the priority queue (priority fees), sends the transaction through multiple RPC nodes, and returns a `Success` status with the `signature` once the transaction lands on Solana Mainnet. Immediately after receiving `Success`, the BFF **DELETES the Redis cache key of the taker wallet** so that the balance and PnL update instantly.

---

## 5. Solana Actions & Blinks Specification (`/api/actions/rwa/[assetId]`)

To support sharing transactions directly on X (Twitter), Telegram and dial.to, the system implements the Solana Actions Specification v2 through the `@solana/actions` package.

### 5.1. Mandatory CORS Headers & Metadata

All routes under `/api/actions/*` and the `/actions.json` file at the root must return the standard Solana Actions CORS header set:

```typescript
import { createActionHeaders, ActionGetResponse, ActionPostResponse } from '@solana/actions';

export const ACTION_HEADERS = createActionHeaders({
  chainId: 'mainnet',
  actionVersion: '2.2.1',
});

// Required: support HTTP OPTIONS for Blink client preflight checks
export async function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}
```

### 5.2. GET & POST Contract for the Quick-Buy Stock Card

**`GET /api/actions/rwa/[assetId]?mint={MINT_ADDRESS}`:**

- The BFF calls `inspectRwaMintSafety` before returning metadata. If the token is Pausable, it returns `disabled: true` with the reason message on the Blink card.
- Returns quick-buy buttons in USDC ($25, $100, $500) and a custom amount input field (`amount`).

**`POST /api/actions/rwa/[assetId]?mint={MINT_ADDRESS}&amount={USDC_AMOUNT}`:**

- Receives `{ account: "<USER_PUBKEY>" }` from the Blink client.
- Applies `enforceIssuerPairConstraints` (ensures the input is `SOLANA_USDC_MINT`).
- Calls `GET https://api.jup.ag/swap/v2/order` with `taker = account` and `excludeRouters=jupiterz`, and returns an `ActionPostResponse` object containing the unsigned transaction, so the user's wallet can sign it directly in the social media feed.
- **Single-signer rule.** In the Actions flow the wallet signs **and sends** the transaction; Jupiter `/execute` is never called. Jupiter adds extra signatures only at `/execute`: the JupiterZ market maker's (RFQ quotes, for example Ondo stocks: live NVDAon order started with `AgAA`, 2 signers) and the gas sponsor's (automatic gasless, taker with less than 0.01 SOL). The BFF therefore excludes JupiterZ and decodes the transaction (legacy or v0): it is returned only when its required signers are exactly `[account]` (live NVDAx order via Metis started with `AQAA`, 1 signer). Otherwise it answers an Actions v2.3 `external-link` response to `{origin}/?buy={assetId}&mint={MINT}&amount={USDC}` with the message "This order is gas-free and must be completed in Reiy.", because the in-app flow goes through `/execute` and supports both cases. The in-app `POST /api/swap/quote` keeps every router.
- Needs live confirmation:
  - Jupiter's docs disagree on gasless with `excludeRouters`: the Swap V2 gasless page (`swap/advanced/gasless.mdx`) says automatic sponsorship still fires through Metis, the older Ultra page (`ultra/gasless.mdx`) says manual-mode params such as `excludeRouters` turn gasless off. Either way the signer check decides; only how often USDC-only wallets get the app link changes.
  - Whether the main blink clients (dial.to, X) render an `external-link` POST response while the server announces `X-Action-Version: 2.2.1`.

---

## 6. Security, Legal Compliance & TradFi Data Strategy

### 6.1. Geofencing & Access Control (Next.js middleware)

- **United States Geofencing:** The Next.js middleware (`apps/web/src/middleware.ts`) checks the hosting geolocation header (`x-vercel-ip-country === 'US'`, any case). Every request to `/api/swap/*`, `/api/actions/*` and `/api/commands/prepare` from a US IP address is rejected with HTTP status **451 Unavailable For Legal Reasons**.
- **Legal structure labels:** Tokens in the loan-participation category (such as Tessera's `tOPENAI`) are flagged with `legalStructure: 'LOAN_PARTICIPATION'` in the configuration database, and the UI must clearly confirm that the holder has no voting rights and no dividend entitlement.

### 6.2. US Reference Price Source Swap Architecture (ReferencePriceAdapter)

Because Pyth Core stops providing free US stock price feeds outside market hours from 15/06/2026, the system separates the reference price source behind the `ReferencePriceAdapter` interface:

```typescript
export type MarketSessionState = 'REGULAR' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';

export interface ReferencePriceQuote {
  symbol: string;
  priceUsd: number;
  session: MarketSessionState;
  updatedAtIso: string;
  sourceProvider: 'finnhub_mvp' | 'marketstack_eod' | 'pyth_pro' | 'massive_stocks';
  /** 'last' = live/delayed last trade; 'eod_close' = close of the latest completed session. */
  priceKind?: 'last' | 'eod_close';
}

export interface ReferencePriceAdapter {
  getQuote(symbol: string): Promise<ReferencePriceQuote>;
}
```

- **MVP / Hackathon mode (`USE_COMMERCIAL_TRADFI_FEED=false`):** The session state (4 NYSE/NASDAQ states, `America/New_York`) is computed locally from the NYSE calendar. The price comes from Finnhub, Marketstack, or both. With both keys, Finnhub serves every close and Marketstack answers only when Finnhub fails, because Marketstack counts each ticker as one request (see below) while Finnhub's free plan allows 60 calls a minute.
  - **Marketstack v2 (fallback, or sole feed without a Finnhub key; `MARKETSTACK_API_KEY`).** Verified on 2026-12-09 against https://docs.apilayer.com/marketstack/docs/getting-started and the team's key:
    - Base URL `https://api.marketstack.com/v2`; the key only goes in the `access_key` query parameter (no header), so request URLs must never be logged.
    - The free plan serves end-of-day data only: `GET /eod/latest?symbols=A,B` works; `/intraday/latest` (any interval, also `after_hours`) and `/stockprice` answer `403 function_access_restricted`. Intervals below 15 min need the Professional plan; `/stockprice` (last trade) needs Professional too.
    - Limits: 100 requests per month on the free plan, 5 requests per second (`429 rate_limit_reached`); a spent quota answers `429 too_many_requests`.
    - One `/eod/latest` request accepts many symbols, but each symbol counts as one request (marketstack.com FAQ: "if a given API request contains 5 tickers, 5 API requests will be consumed"); unknown symbols are left out of `data`. Class shares use a hyphen (`BRK-B`).
    - Bar fields: `symbol`, `open`, `high`, `low`, `close`, `volume`, `adj_*`, `split_factor`, `dividend`, `exchange` (MIC), `price_currency`, `date` (`2026-12-08T00:00:00+0000`).
    - The adapter batches symbols requested within 25 ms into one request, caches each close until the next bar is due (20:00 ET on the next NYSE trading day; hourly retries while the newest bar is missing), and labels quotes `priceKind: 'eod_close'`. The UI must present them as "previous close", never as a live price.
  - **Finnhub (`FINNHUB_API_KEY`, primary)**: `/quote` with a 60 s cache, labelled `priceKind: 'eod_close'`. The adapter answers the latest final close: while the regular session runs (`t` is today, `c` is live) it answers `pc` dated the last closed session; otherwise `c` dated `t`'s ET day. A today's close is therefore available from 16:00 ET (13:00 on early-close days), before Marketstack's bar. Needs live confirmation: that `c` stays at the regular-session close after 16:00 ET (no extended-hours trades on the free plan).
- **Commercial mode (`USE_COMMERCIAL_TRADFI_FEED=true`):** Switch via environment variable to a commercially licensed data feed (Massive Stocks Business or Pyth Pro) without changing the data structure returned to the UI.

---

## 8. Command Feed (Core Consumer Experience)

Reiy's main screen is not a dashboard. It is a short feed of plain-language **commands** that the
market keeps updating, for example _"Buy NVIDIA 0.8% below the NYSE close, through NVDAx —
[Buy $20]"_. The user picks a command, confirms a prefilled order and signs. This follows the
CoinGecko Long Tail Consumer Apps brief: a clear answer without jargon or ten-tab dashboards.

### 8.1. Principles

- **Deterministic rules, no AI.** Commands come from fixed rules over measured data. Every number
  in a command's text comes from the same snapshot as its metrics; text is built from templates.
- **Never auto-execute.** A command only prefills an order. Picking it re-checks the market
  (`prepare`), and the user confirms and signs.
- **Push, not polling.** The BFF recomputes commands when prices or mint safety change and pushes
  them over SSE (`/api/stream/commands`).
- **Stable on screen.** Hysteresis (enter and exit thresholds differ) and a minimum display time
  stop commands from flickering. Two changes end the minimum display time early: a token that
  becomes blocked, and the NYSE opening bell for buy and gap commands (§8.3 "Sessions").
- **Honest labels.** The reference is the NYSE previous close (`priceKind: 'eod_close'`), always
  named with its date. Every command shows how fresh it is.
- **Blocked tokens are never a buy.** A token the Token2022SafetyGuard blocks only appears as a
  safety alert.

### 8.2. Universe

- The watchlist is the top 20 stocks/ETFs by tokenized market cap from `/rwas/markets` that have at
  least one Solana token (`platforms.solana`), refreshed with the screener cache (60 s).
- For each asset: its logo (the `/rwas/{id}` image, https only), every Solana token (`/rwas/{id}`), its onchain price and DEX reserve
  (`/onchain/simple/.../token_price` with `include_total_reserve_in_usd`, live updates from the
  CoinGecko WebSocket), its safety report, and the asset's NYSE previous close (Marketstack, one
  batched request for the watchlist).
- Safety reports stay within the Solana RPC plan's per-second rate limit. Up to 40 tokens are
  watched live through the safety hub (§2.3: one batched `getMultipleAccountsInfo` per
  `SOLANA_SAFETY_POLL_MS` for all of them by default); the others are read together with
  `getMultipleAccountsInfo` every 5 minutes (at most 100 mints per request, one request per
  refresh in practice).
- `GET /api/rwa/watchlist` serves this whole universe from the hub's memory (price, reserve,
  premium vs the NYSE close, safety per token), so the Markets view covers every watched asset,
  not only those with a command; live changes still come from the commands stream.

### 8.3. Command types (MVP)

| Type                    | Trigger                                                                                                                                                                                                           | Text template                                                                                                                   | Action                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `buy_below_reference`   | NYSE session is `PRE_MARKET`, `AFTER_HOURS` or `CLOSED` (weekends and holidays included) and the best tradable token is at least **0.8% below** the NYSE previous close; leaves under **0.5%**. Reserve ≥ $25,000 | "Buy {name} {pct}% below the NYSE close of {date}, through {token}"                                                             | `buy` with a suggested amount ($20) |
| `off_hours_gap`         | NYSE session is `PRE_MARKET`, `AFTER_HOURS` or `CLOSED` and the best token is **≥ 1.5% above** the previous close; leaves under 1.0%                                                                              | "{name} trades {pct}% above its last NYSE close while the market is closed"                                                     | `view`                              |
| `safety_alert`          | A watchlist token's safety report has `canTrade: false` (paused mint or multiplier window), in every session                                                                                                      | "{token} is paused by its issuer — trading is blocked" / "{token} is changing its share multiplier — trading resumes at {time}" | `view` (explains why)               |
| `take_profit` (stretch) | With a connected wallet: unrealized PnL of a held RWA token ≥ 5%, in every session                                                                                                                                | "You are up {pct}% on {name} — sell half?"                                                                                      | `sell` 50%                          |

Thresholds. The buy entry is configurable with `BUY_ENTER_DISCOUNT_PCT` (0.05–5, default 0.8);
the exit keeps the same proportion (0.8 → 0.5, so 0.25 → 0.1563). The hub and `prepare` use the
same values, so a re-check never contradicts the feed. Lowering it only lets smaller real
discounts through: every number a command shows is still measured data.

Sessions. The reference is the NYSE previous close (Marketstack end-of-day): outside the regular
session it is the latest real price of the stock, but during the regular session the stock trades
live and Reiy has no live price, so a gap to yesterday's close mostly means the stock itself moved
today. `buy_below_reference` and `off_hours_gap` therefore only run outside `REGULAR`. When the
regular session starts, both leave the feed at once with `MARKET_OPEN`, even inside their minimum
display time (a misleading command must not stay 10 s more), and `prepare` answers
`409 COMMAND_STALE` with `MARKET_OPEN`. The hub re-reads the session on every evaluation and at
least once a minute, so they leave within a minute of the opening bell. `safety_alert` and
`take_profit` run in every session.

No double commands. Outside the regular session a discount is a `buy_below_reference` and a
premium is an `off_hours_gap`: a 1.5% discount is past the 0.8% buy threshold anyway, so
`off_hours_gap` covers premiums only and an asset never gets both for the same gap. When a premium
turns into a discount the gap leaves (`TRIGGER_GONE`, after its minimum display time) and the buy
enters.

Token symbols. CoinGecko sends token symbols in any case (`nvdax`, `NVDAON`). The BFF shows them
one way on every surface (`displayTokenSymbol` in `@reiy/core`, applied where the watchlist,
snapshots, commands, Blinks and the asset sheet read them): xStocks (`xstocks-ecosystem`) `NVDAx`,
Ondo (`ondo-tokenized-assets`) `NVDAon`, others uppercase (`NBIS`); a mixed-case symbol of another
issuer is kept (`DEMOx`). Trades, quotes and Blinks address tokens by mint, never by symbol.

Premium: `premiumPct = tokenPriceUsd / referenceCloseUsd − 1`, where the token price is CoinGecko's
onchain USD price of one displayed token. Whether CoinGecko's price already reflects the Scaled
UI multiplier must be confirmed live before demo; until then the multiplier is shown next to the
premium.

Ranking: `safety_alert` for tokens the wallet holds first; then by `|premiumPct| ×
log10(reserveUsd)`; exact score ties break on the buy's confidence (§8.6, larger `sigma` first),
then on the id. The feed shows at most 5 commands. A command stays at least 10 s once shown.
Command ids are deterministic (`{type}:{assetId}:{mint}`), so updates replace rather than add.

Demo mode (hackathon only): when `DEMO_ASSET_MINT` is set, the feed also carries "Reiy Demo Stock
(devnet)", a devnet Token-2022 mint the team controls. It is labelled as a devnet demo, always
ranked first (`featuredAssetIds`), its safety comes from devnet, and `prepare` refuses it. It exists
only to show the live pause → safety alert moment on stage. Its buy command follows the session
rule like any other, so it only shows outside the NYSE regular session; the pause → safety alert
moment works in every session.

### 8.4. Picking a command (`prepare`)

`POST /api/commands/prepare` re-evaluates the command against fresh data:

1. If the trigger no longer holds, the token became blocked or the NYSE regular session started
   (`MARKET_OPEN`) → `409 COMMAND_STALE` with the current state, and the UI explains what changed.
2. Otherwise it quotes the asset's top two Solana tokens with Jupiter for the same USDC amount, in
   parallel, picks the one that yields the most shares after fees (normalised by each token's
   active multiplier), runs the safety guard on it, and returns the order like
   `POST /api/swap/quote` plus `chosen`, `alternatives` and a templated `explanation`. The wallet
   checks of §4.2 apply: one USDC balance read before any quote (`INSUFFICIENT_FUNDS`), and a SOL
   read only when the chosen order is not gasless (`INSUFFICIENT_SOL_FOR_GAS`).
3. The client signs and executes through `POST /api/swap/execute` as usual.

### 8.5. Out of scope for the hackathon

Yield on idle cash through tokenized T-bills (USDY) and borrowing USDC against tokenized stocks
(Kamino) stay on the roadmap slide: both need new protocol integrations and add risk the demo
cannot cover in time.

### 8.6. Buy signals: suggested size and confidence

Every `buy_below_reference` command carries two deterministic signals in its `metrics`, so a
newcomer sees how much to buy and a trader sees how unusual the discount is. Both are pure
functions in `@reiy/core` (`commands/sizing.ts`, `commands/confidence.ts`). Other command types
never carry these fields.

**Suggested size (`maxSizeUsd`, `impactAt20Pct`).** No extra Jupiter call: the estimate uses the
token's DEX reserve `R` (CoinGecko `total_reserve_in_usd`, already in the snapshot). Model: one
constant-product pool (`x · y = k`) with half of `R` on the USDC side, `X = R / 2`. Buying with
`x` USD returns `Y·x / (X + x)` tokens instead of the `x / P` the spot price promises, so the share
of the output lost to price impact is

    impact(x) = x / (R/2 + x)
    maxSize   = I · (R/2) / (1 − I),  I = MAX_IMPACT_PCT = 0.5%

`maxSizeUsd` is `maxSize` rounded down to two significant digits (whole dollars below $100), so
the rounded size still stays under the cap; `impactAt20Pct` is `impact($20)` in percent. Examples:
R = $25,000 → $62; R = $1M → $2,500; R = $5M → $12,000. Splitting an order across several
constant-product pools at one price behaves like one pool with their summed reserves, which is
why the total reserve is the input. Limits: concentrated-liquidity pools (Orca Whirlpools,
Meteora DLMM, Raydium CLMM) fill small orders better and large ones can leave their range; RFQ
makers (JupiterZ, used for Ondo) quote outside the pools; pool fees and a SOL hop are ignored.
It sizes an order; the Jupiter quote at `prepare` stays the number the user signs.

**Confidence (`confidence`).** How unusual today's discount is against the token's own history:

- Data, loaded once per UTC day per token with a reserve ≥ $25,000 (`historyRetryMs`, 15 min, after
  a failure), never per tick:
  - token closes: GeckoTerminal daily OHLCV of the token's deepest pool by `reserve_in_usd`
    (`GET /onchain/networks/solana/tokens/{mint}/pools`, then
    `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?token={mint}&currency=usd&limit=35`;
    1 h cache each). The token-address OHLCV endpoint is paid-only, the pool one is not. These are
    `/onchain/*` data, so the commands stream keeps its `attribution` field (invariant 6).
  - NYSE closes: ONE batched Marketstack request for every watchlist ticker,
    `GET /v2/eod?symbols=A,B,…&date_from={today − 30 days}&limit=1000` (`close`, not `adj_close`,
    like the reference), cached per symbol in the shared cache (Upstash in production) until the
    next end-of-day bar is due (20:00 ET on the next NYSE trading day). Unknown symbols are cached
    as empty series. After a failed request no new one is sent until that same time.
- Alignment: the token's daily candle of UTC day `d` closes at 00:00 UTC of `d + 1` (19:00 or
  20:00 New York), after the NYSE close of `d`, so `premium_d = tokenClose_d / nyseClose_d − 1` is an
  after-hours price against that day's close, the same comparison the live command makes. Only
  dates with both closes count; today's open candle never does; samples beyond ±20% are dropped
  as splits or multiplier changes, not market discounts.
- Statistics over the `n` aligned sessions: mean `m`, sample standard deviation `s` (n − 1),
  `sigma = (m − premium_today) / s` (standard deviations deeper than usual; negative when
  shallower), `percentile` = share of sessions whose premium was above today's (today's discount
  was deeper than on that share). Level: `rare` when `sigma ≥ 2`, `uncommon` when `sigma ≥ 1`,
  else `common`.
- `confidence: null` with fewer than 10 aligned sessions (`MIN_CONFIDENCE_SESSIONS`), a flat
  history, `MARKETSTACK_HISTORY` off (the default), no Marketstack key (Finnhub and commercial
  feeds have no history adapter) or a failed load. Reiy never invents a history.

Ranking uses confidence only to break exact score ties (§8.3): safety and the premium score keep
deciding the order, and scores are floats, so in practice the ranking is unchanged.

Request budget:

| Source                                      | Calls                                                      | Per month (about)      |
| ------------------------------------------- | ---------------------------------------------------------- | ---------------------- |
| Marketstack `/eod`                          | 1 batched request per NYSE trading day, 1 count per ticker | about 420 (20 tickers) |
| Marketstack `/eod/latest` (§6.2, unchanged) | 1 per trading day plus hourly retries, 1 count per ticker  | about 420+             |
| CoinGecko pools + OHLCV                     | 2 per deep token per UTC day (≤ 40 tokens)                 | ≤ 2,400                |

Marketstack counts every ticker in a request as one request ("if a given API request contains 5
tickers, 5 API requests will be consumed", marketstack.com FAQ). Batching saves round trips, not
quota. So the history is opt-in: `MARKETSTACK_HISTORY=true` turns it on, and the default `false`
leaves `confidence` null. Turn it on only with a paid Marketstack plan. Note that the reference
closes of §6.2 alone already exceed the free plan's 100 requests a month at about 20 tickers. A
restart with the in-memory cache (no Upstash) re-reads history once.

Failures and concurrency. A failed history request blocks new ones in the shared cache, keyed by
an 8-character SHA-256 fingerprint of the API key: until the next end-of-day bar for a quota, plan
or key error (`usage_limit_reached`, `function_access_restricted`, 401/403), 15 minutes for
anything else (timeout, 5xx, per-second rate limit). One instance at a time loads: it holds a
30 s loading lock in the cache, and other instances wait up to 15 s for the cached series instead
of spending the same requests. The lock is best effort (read then write), so it narrows rather
than closes the window for a duplicate request.

Needs live confirmation (checked only against docs.coingecko.com, the Marketstack docs and the
keyless public API, which refuses `/tokens/{mint}/pools` without a key):

- That the free plan serves `/v2/eod` with `date_from` (history depth).
- That a GeckoTerminal daily candle's timestamp is the start of its UTC day.
- The `/pools` and `/ohlcv/day` response shapes with the pro key (`data[].attributes.address`,
  `reserve_in_usd`, `data.attributes.ohlcv_list` newest first).

## 7. Environment Variables

```bash
# Solana RPC & Program Configuration
SOLANA_RPC_URL="https://YOUR-ENDPOINT.solana-mainnet.quiknode.pro/YOUR_TOKEN/"
SOLANA_WS_URL="wss://YOUR-ENDPOINT.solana-mainnet.quiknode.pro/YOUR_TOKEN/" # optional, subscribe transport only
SOLANA_SAFETY_TRANSPORT="poll" # optional: poll (default) | subscribe (§2.3)
SOLANA_SAFETY_POLL_MS="10000"  # optional: poll interval, minimum 2000
NEXT_PUBLIC_SOLANA_CLUSTER="mainnet-beta"

# CoinGecko API (server-side only)
COINGECKO_PRO_API_KEY="CG-XXXXXXXXXXXXXXXXXXXX"
COINGECKO_BASE_URL="https://pro-api.coingecko.com/api/v3"

# Jupiter Swap V2 & Referral
JUPITER_API_KEY="" # optional
JUPITER_BASE_URL="https://api.jup.ag/swap/v2"
JUPITER_REFERRAL_ACCOUNT="" # leave empty in the MVP
JUPITER_REFERRAL_FEE_BPS="50"

# Embedded Wallet (Privy)
NEXT_PUBLIC_PRIVY_APP_ID="YOUR_PRIVY_APP_ID"
PRIVY_APP_SECRET="YOUR_PRIVY_APP_SECRET"

# Upstash Redis Cache
UPSTASH_REDIS_REST_URL="https://YOUR_INSTANCE.upstash.io"
UPSTASH_REDIS_REST_TOKEN="YOUR_UPSTASH_TOKEN"
# Or KV_REST_API_URL / KV_REST_API_TOKEN, as set by the Vercel Marketplace Upstash integration.

# TradFi Reference Price Adapter
USE_COMMERCIAL_TRADFI_FEED="false"
FINNHUB_API_KEY="YOUR_FINNHUB_FREE_KEY"
COMMERCIAL_TRADFI_API_KEY=""
```

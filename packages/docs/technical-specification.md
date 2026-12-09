# TECHNICAL SPECIFICATION

**Project:** SolRWA Terminal — Multi-Issuer Tokenized Stock Trading & Analytics Platform on Solana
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
       ├──► Token2022SafetyGuard (@solana/kit + @solana/spl-token + Helius RPC)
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

| Extension          | Type Enum (`@solana/spl-token`)   | Economic & Technical Impact                                                                                                                                                                                                               | Mandatory Rule at SolRWA Terminal                                                                                                                                     |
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

---

## 3. CoinGecko API Integration Specification (RWA, Onchain & Wallets)

All requests to CoinGecko are made from the Next.js BFF layer using the `x-cg-pro-api-key` authentication header (or `x-cg-demo-api-key` for the test environment), and pass through an Upstash Redis cache layer.

### 3.1. CoinGecko RWA Endpoints (`/api/v3/rwas/*`)

**`GET /api/v3/rwas/list`** (Redis TTL: 900s)

- Purpose: Retrieve the full catalog of underlying RWA assets (including untokenized assets added since 18/11/2026) to build the search index and map `rwa_id` values (e.g. `nvidia`, `spdr-s-p-500-etf`).
- Parameters: `asset_type` (`stock`, `etf`, `commodity`, `treasury`, `private_credit`).

**`GET /api/v3/rwas/markets`** (Redis TTL: 60s)

- Purpose: Provide data for the unified Multi-Issuer Screener table.
- Required parameters:
  - `vs_currency=usd`
  - `per_page=250` (maximum allowed)
  - `include_non_tokenized=false` (default: show only assets that already have tokens; switch to `true` when the user enables the potential-assets / Pipeline filter).

**`GET /api/v3/rwas/{id}`** (Redis TTL: 60s)

- Purpose: Retrieve detailed data for one underlying asset, including all issued multi-chain tokens.
- Required parameters:
  - `tokens=true` (returns the contract addresses per issuer, such as xStocks and Ondo)
  - `tokenized_market_data=true`
  - `perps_market_data=true` (RWA perpetual futures data, where available)
- BFF filtering logic: Filter the `tokens` array by `network === "solana"` to display the variants tradable directly on Solana.

**`GET /api/v3/rwas/{id}/tickers`** (Redis TTL: 60s, requires Basic+ plan)

- Purpose: Compare liquidity and slippage between Solana DEXs and centralized exchanges (CEX).
- Parameters: `include_exchange_logo=true`, `depth=true` (returns `cost_to_move_up_usd` and `cost_to_move_down_usd` at a 2% band), `order=volume_desc`.

**`GET /api/v3/rwas/{id}/market_chart`** (Redis TTL: 60s for `days=1`, 900s for `days > 1`, requires Basic+ plan)

- Purpose: Chart historical price compared with the US session price (stock data archived from 01/07/2025).
- Parameters: `vs_currency=usd`, `days=1` (returns 5-minute resolution) or `days=7` / `30` (returns hourly resolution).

### 3.2. CoinGecko Onchain (GeckoTerminal) & Solana Wallets Endpoints

| Endpoint                                                             | Minimum plan | Redis TTL | Technical Constraints & Error Handling                                                                                                                                                                               |
| -------------------------------------------------------------------- | ------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v3/onchain/simple/networks/solana/token_price/{addresses}` | Demo+        | 15s       | Pass up to 30 mint addresses separated by commas; include `include_total_reserve_in_usd=true` to aggregate total Solana DEX liquidity.                                                                               |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/info`          | Demo+        | 300s      | Check the `gt_score` reliability score, `mint_authority` and `freeze_authority` status, and the `is_honeypot` warning flag.                                                                                          |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders`   | Analyst+     | 600s      | On Solana, a maximum of 40 top holders is returned (versus 50 on EVM); display the `wallet_tag` label (e.g. `Liquidity Pool`, `Issuer Treasury`).                                                                    |
| `GET /api/v3/onchain/wallets/{address}/balances`                     | Analyst+     | 30s       | **HARD RULE:** `networks=solana` is mandatory. Never mix EVM networks in the same call, because the API returns HTTP 400 Bad Request. If `balance` returns `null` (for new tokens), use `balance_raw / 10^decimals`. |
| `GET /api/v3/onchain/wallets/{address}/pnl`                          | Analyst+     | 60s       | **HARD RULE:** `networks=solana` is mandatory. Returns `realized_pnl_usd`, `unrealized_pnl_usd` and the average cost basis per RWA token in the wallet.                                                              |

**Mandatory Attribution Requirement:** Every UI component that displays onchain price data, pool charts or holder lists from the `/onchain/*` group must clearly show the GeckoTerminal logo and the text **"Powered by CoinGecko API"**.

---

## 4. Transaction Execution Specification: Jupiter Swap V2 Gasless & Ondo Routing

SolRWA Terminal uses the Jupiter Swap V2 API (`https://api.jup.ag/swap/v2`) as its sole meta-aggregator router, combining AMM liquidity (Metis), RFQ market making (JupiterZ), Dflow and OKX DEX simultaneously.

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

- Cost: 1 credit per request.
- Main parameters:
  - `inputMint`: Mint address of the asset being sold (e.g. USDC).
  - `outputMint`: Mint address of the RWA asset being bought (e.g. NVDAx or NVDAon).
  - `amount`: Quantity in Raw Base Units (validated by `computeSafeSellRawAmount`).
  - `taker`: User wallet address (Privy Embedded Wallet or Phantom).
  - `referralAccount` & `referralFee`: Platform fee-receiving wallet address (50 to 255 bps).
- Automatic gasless mechanism: When the `taker` wallet holds less than 0.01 SOL (for example, a newly created Privy wallet funded only with USDC), Jupiter Swap V2 automatically pays the network fee (`signatureFeePayer` differs from `taker`) and deducts a small portion from the swapped asset. The BFF checks `signatureFeePayer !== taker` to display the "0 SOL Gasless" badge in the UI.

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
- Calls `GET https://api.jup.ag/swap/v2/order` with `taker = account` and returns an `ActionPostResponse` object containing the unsigned transaction, so the user's wallet can sign it directly in the social media feed.

---

## 6. Security, Legal Compliance & TradFi Data Strategy

### 6.1. Geofencing & Access Control (Edge Middleware)

- **United States Geofencing:** The Vercel/Next.js Edge Middleware checks the geolocation header (`x-vercel-ip-country === 'US'`). Every request to the transaction execution endpoints (`/api/swap/*`, `/api/actions/*`) from a US IP address is rejected with HTTP status **451 Unavailable For Legal Reasons**.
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
  sourceProvider: 'finnhub_mvp' | 'pyth_pro' | 'massive_stocks';
}

export interface ReferencePriceAdapter {
  getQuote(symbol: string): Promise<ReferencePriceQuote>;
}
```

- **MVP / Hackathon mode (`USE_COMMERCIAL_TRADFI_FEED=false`):** Uses the Finnhub Free API with a 60s Redis TTL cache to classify the 4 NYSE/NASDAQ trading session states in the `America/New_York` (ET) time zone.
- **Commercial mode (`USE_COMMERCIAL_TRADFI_FEED=true`):** Switch via environment variable to a commercially licensed data feed (Massive Stocks Business or Pyth Pro) without changing the data structure returned to the UI.

---

## 7. Environment Variables

```bash
# Solana RPC & Program Configuration
SOLANA_RPC_URL="https://mainnet.helius-rpc.com/?api-key=YOUR_KEY"
NEXT_PUBLIC_SOLANA_CLUSTER="mainnet-beta"

# CoinGecko API (server-side only)
COINGECKO_PRO_API_KEY="CG-XXXXXXXXXXXXXXXXXXXX"
COINGECKO_BASE_URL="https://pro-api.coingecko.com/api/v3"

# Jupiter Swap V2 & Referral
JUPITER_API_KEY="YOUR_JUPITER_API_KEY"
JUPITER_REFERRAL_ACCOUNT="YOUR_SOLANA_REFERRAL_PUBKEY"
JUPITER_REFERRAL_FEE_BPS="50"

# Embedded Wallet (Privy)
NEXT_PUBLIC_PRIVY_APP_ID="YOUR_PRIVY_APP_ID"
PRIVY_APP_SECRET="YOUR_PRIVY_APP_SECRET"

# Upstash Redis Cache
UPSTASH_REDIS_REST_URL="https://YOUR_INSTANCE.upstash.io"
UPSTASH_REDIS_REST_TOKEN="YOUR_UPSTASH_TOKEN"

# TradFi Reference Price Adapter
USE_COMMERCIAL_TRADFI_FEED="false"
FINNHUB_API_KEY="YOUR_FINNHUB_FREE_KEY"
COMMERCIAL_TRADFI_API_KEY=""
```

# TÀI LIỆU ĐẶC TẢ KỸ THUẬT (TECHNICAL SPECIFICATIONS)

**Dự án:** SolRWA Terminal — Nền tảng Giao dịch & Phân tích Cổ phiếu Token hóa Đa nhà phát hành trên Solana
**Phiên bản:** v2026.12 (Production & Hackathon Architecture)
**Ngăn xếp cốt lõi:** Next.js 15 (App Router BFF), TypeScript 5.x, Upstash Redis, @solana/kit & @solana/spl-token, @solana/actions, Jupiter Swap V2 API, CoinGecko Pro/Analyst API, Solana MCP Server & CoinGecko MCP Server.

---

## 1. KIẾN TRÚC HỆ THỐNG & TÍCH HỢP DUAL-MCP (MODEL CONTEXT PROTOCOL)

Hệ thống áp dụng mô hình Stateless Backend-for-Frontend (BFF) kết hợp Dual-MCP Architecture (sử dụng đồng thời Solana MCP Server và CoinGecko MCP Server) nhằm chuẩn hóa dữ liệu đa nguồn và kiểm chứng giao dịch trước khi ký.

### 1.1. Sơ đồ Luồng Dữ liệu & Tầng Kết nối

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
       ├──► Geo-IP Middleware (Chặn thực thi Swap từ Hoa Kỳ - US Geofencing)
       ├──► Token2022SafetyGuard (@solana/kit + @solana/spl-token + Helius RPC)
       ├──► CoinGecko RWA & Onchain Adapter (PRO_API_KEY / DEMO_API_KEY)
       ├──► Jupiter Swap V2 Meta-Aggregator (Metis + JupiterZ RFQ + Dflow + OKX)
       └──► ReferencePriceAdapter (Finnhub Free MVP <-> Pyth Pro / Massive Commercial)
```

### 1.2. Cấu hình Dual-MCP Server cho Quy trình Phát triển & Kiểm thử Tự động

Để các AI Agent / IDE (Cursor, Claude Code) truy xuất trực tiếp tài liệu chuẩn của Solana và dữ liệu thị trường thực tế từ CoinGecko trong quá trình xây dựng và kiểm thử hồi quy, cấu hình tệp `.mcp.json` tại thư mục gốc dự án như sau:

```json
{
  "mcpServers": {
    "solana-dev-mcp": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.solana.com/mcp"],
      "description": "Solana Official MCP: Truy vấn chuẩn Solana Docs, Token-2022 Extensions, @solana/kit và Solana Actions/Blinks"
    },
    "coingecko-mcp": {
      "command": "npx",
      "args": ["-y", "@coingecko/coingecko-mcp"],
      "env": {
        "COINGECKO_PRO_API_KEY": "${COINGECKO_PRO_API_KEY}",
        "COINGECKO_ENVIRONMENT": "pro"
      },
      "description": "CoinGecko Official MCP: Truy xuất schema & dữ liệu trực tiếp từ /rwas/*, /onchain/* (GeckoTerminal) và /onchain/wallets/*"
    }
  }
}
```

Vai trò kỹ thuật của từng MCP Server trong hệ thống:

**Solana MCP** (`https://mcp.solana.com/mcp`):
- Cung cấp công cụ `Solana_Expert__Ask_For_Help` và `Solana_Documentation_Search` để đối chiếu cấu trúc byte của các tiện ích mở rộng Token-2022 (ScaledUiAmountConfig, PausableConfig, PermanentDelegate, TransferHook) theo đúng phiên bản `@solana/spl-token` mới nhất.
- Kiểm chứng chuẩn giao dịch phiên bản (VersionedTransaction v0) và đặc tả header CORS của Solana Actions v2.

**CoinGecko MCP** (`@coingecko/coingecko-mcp`):
- Xác thực cấu trúc phản hồi (JSON Schema) của nhóm endpoint mới `/api/v3/rwas/*` (ra mắt cuối năm 2026) và nhóm `/api/v3/onchain/wallets/{address}/*`.
- Kiểm thử bộ lọc `networks=solana` để phòng ngừa lỗi HTTP 400 Bad Request khi truy vấn danh mục ví.

---

## 2. ĐẶC TẢ SOLANA TOKEN-2022 & LÁ CHẮN AN TOÀN (Token2022SafetyGuard)

Theo tài liệu chính thức của Solana (SPL Token-2022 Program ID: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`), các cổ phiếu token hóa như xStocks (Backed) sử dụng Token-2022 để thực thi các nghiệp vụ chứng khoán truyền thống (chia tách cổ phiếu, tái đầu tư cổ tức, tạm ngừng giao dịch khẩn cấp và thu hồi theo yêu cầu pháp lý).

### 2.1. Phân tích 4 Token Extensions Trọng yếu

| Extension | Type Enum (`@solana/spl-token`) | Tác động Kinh tế & Kỹ thuật | Quy tắc Bắt buộc tại SolRWA Terminal |
|---|---|---|---|
| Scaled UI Amount | `ExtensionType.ScaledUiAmount` | Tài khoản Mint lưu trường `multiplier` (f64) và `newMultiplier` + `newMultiplierEffectiveTimestamp`. Số dư hiển thị bằng `raw_amount * active_multiplier`, nhưng số dư lưu trữ thực tế trên chuỗi (`raw_amount`) không đổi. | Mọi tham số `amount` gửi tới Jupiter Swap V2 bắt buộc tính theo Raw Base Units (`<= raw_balance`). Không bao giờ lấy số dư đã nhân hệ số làm trần lệnh bán. |
| Pausable | `ExtensionType.Pausable` | Tài khoản Mint chứa trạng thái boolean `paused`. Khi `paused === true`, mọi lệnh Transfer, MintTo, Burn đều thất bại trên runtime của Solana. | Kiểm tra nóng qua RPC trước khi dựng giao dịch. Nếu `paused === true`, vô hiệu hóa nút Mua/Bán và hiển thị mã lỗi `MINT_PAUSED_BY_ISSUER`. |
| Permanent Delegate | `ExtensionType.PermanentDelegate` | Cấp quyền cho một địa chỉ ủy quyền vĩnh viễn của nhà phát hành có thể chuyển hoặc đốt token từ bất kỳ tài khoản token nào mà không cần chữ ký chủ ví. | Bắt buộc hiển thị huy hiệu minh bạch quyền kiểm soát nhà phát hành trong bảng thông tin chi tiết token. |
| Transfer Hook | `ExtensionType.TransferHook` | Gọi tới một chương trình kiểm tra danh sách trắng/đen (KYC/AML) mỗi khi token được chuyển giao. | Truyền đầy đủ các tài khoản phụ trợ (`extraAccountMetaList`) thông qua Jupiter router; cấm giao dịch ngang hàng trực tiếp bỏ qua router. |

### 2.2. Thuật toán Tính toán & Kiểm tra Tiền giao dịch (TypeScript Implementation)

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

const MULTIPLIER_GUARD_WINDOW_SEC = 15 * 60; // Khóa mua ±15 phút quanh thời điểm đổi hệ số

export async function inspectRwaMintSafety(
  rpcUrl: string,
  mintAddress: string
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

  // 1. Kiểm tra Pausable Extension
  const pausable = getPausableConfig(mint);
  const isPaused = Boolean(pausable?.paused);

  // 2. Kiểm tra Scaled UI Amount Extension
  const scaledConfig = getScaledUiAmountConfig(mint);
  let activeMultiplier = 1;
  let inMultiplierTransitionWindow = false;

  if (scaledConfig) {
    const effectiveTs = Number(scaledConfig.newMultiplierEffectiveTimestamp);
    activeMultiplier =
      nowSec >= effectiveTs ? scaledConfig.newMultiplier : scaledConfig.multiplier;

    if (effectiveTs > 0 && Math.abs(nowSec - effectiveTs) <= MULTIPLIER_GUARD_WINDOW_SEC) {
      inMultiplierTransitionWindow = true;
    }
  }

  // 3. Kiểm tra Permanent Delegate & Transfer Hook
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
 * Quy tắc bất biến: Tính số lượng nguyên tử (Raw Amount) gửi lên Jupiter.
 * Luôn kẹp trần theo rawBalance thực tế trên chuỗi.
 */
export function computeSafeSellRawAmount(params: {
  desiredUiAmount: number;
  rawBalance: bigint;
  decimals: number;
  activeMultiplier: number;
}): bigint {
  const scaleFactor = 10 ** params.decimals;
  const estimatedRaw = BigInt(
    Math.floor((params.desiredUiAmount / params.activeMultiplier) * scaleFactor)
  );
  return estimatedRaw > params.rawBalance ? params.rawBalance : estimatedRaw;
}
```

---

## 3. ĐẶC TẢ TÍCH HỢP COINGECKO API (RWA, ONCHAIN & WALLETS)

Tất cả yêu cầu tới CoinGecko được gọi từ tầng Next.js BFF sử dụng header xác thực `x-cg-pro-api-key` (hoặc `x-cg-demo-api-key` cho môi trường thử nghiệm) và đi qua lớp đệm Upstash Redis.

### 3.1. Nhóm CoinGecko RWA Endpoints (`/api/v3/rwas/*`)

**`GET /api/v3/rwas/list`** (Redis TTL: 900s)
- Mục đích: Lấy danh mục toàn bộ tài sản RWA cơ sở (bao gồm cả tài sản chưa token hóa được bổ sung từ ngày 18/11/2026) để lập chỉ mục tìm kiếm và ánh xạ `rwa_id` (ví dụ: `nvidia`, `spdr-s-p-500-etf`).
- Tham số: `asset_type` (`stock`, `etf`, `commodity`, `treasury`, `private_credit`).

**`GET /api/v3/rwas/markets`** (Redis TTL: 60s)
- Mục đích: Cung cấp dữ liệu cho bảng Multi-Issuer Screener hợp nhất.
- Tham số bắt buộc:
  - `vs_currency=usd`
  - `per_page=250` (tối đa cho phép)
  - `include_non_tokenized=false` (mặc định chỉ hiển thị tài sản đã có token; chuyển sang `true` khi người dùng bật bộ lọc tài sản tiềm năng/Pipeline).

**`GET /api/v3/rwas/{id}`** (Redis TTL: 60s)
- Mục đích: Lấy dữ liệu chi tiết một tài sản cơ sở cùng toàn bộ danh sách token phát hành đa chuỗi.
- Tham số bắt buộc:
  - `tokens=true` (trả về danh sách contract address theo từng nhà phát hành như xStocks, Ondo)
  - `tokenized_market_data=true`
  - `perps_market_data=true` (dữ liệu hợp đồng tương lai vĩnh cửu RWA nếu có)
- Logic lọc phía BFF: Lọc mảng `tokens` theo `network === "solana"` để hiển thị các biến thể giao dịch trực tiếp trên Solana.

**`GET /api/v3/rwas/{id}/tickers`** (Redis TTL: 60s, yêu cầu gói Basic+)
- Mục đích: Đối chiếu thanh khoản và độ trượt giá giữa các sàn DEX Solana và sàn tập trung (CEX).
- Tham số: `include_exchange_logo=true`, `depth=true` (trả về `cost_to_move_up_usd` và `cost_to_move_down_usd` ở biên độ 2%), `order=volume_desc`.

**`GET /api/v3/rwas/{id}/market_chart`** (Redis TTL: 60s cho `days=1`, 900s cho `days > 1`, yêu cầu gói Basic+)
- Mục đích: Vẽ biểu đồ lịch sử giá so sánh với giá phiên Mỹ (dữ liệu cổ phiếu lưu trữ từ 01/07/2025).
- Tham số: `vs_currency=usd`, `days=1` (trả về độ phân giải 5 phút) hoặc `days=7` / `30` (trả về độ phân giải theo giờ).

### 3.2. Nhóm CoinGecko Onchain (GeckoTerminal) & Solana Wallets Endpoints

| Endpoint | Gói tối thiểu | Redis TTL | Ràng buộc Kỹ thuật & Xử lý Lỗi |
|---|---|---|---|
| `GET /api/v3/onchain/simple/networks/solana/token_price/{addresses}` | Demo+ | 15s | Truyền danh sách tối đa 30 địa chỉ Mint cách nhau bởi dấu phẩy; kèm `include_total_reserve_in_usd=true` để gom tổng thanh khoản DEX Solana. |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/info` | Demo+ | 300s | Kiểm tra điểm tin cậy `gt_score`, trạng thái `mint_authority`, `freeze_authority` và cờ cảnh báo `is_honeypot`. |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders` | Analyst+ | 600s | Trên Solana giới hạn tối đa 40 ví nắm giữ lớn nhất (khác với 50 trên EVM); hiển thị nhãn `wallet_tag` (ví dụ: `Liquidity Pool`, `Issuer Treasury`). |
| `GET /api/v3/onchain/wallets/{address}/balances` | Analyst+ | 30s | **QUY TẮC CỨNG:** Bắt buộc truyền `networks=solana`. Không được trộn mạng EVM trong cùng một lời gọi vì API sẽ trả về HTTP 400 Bad Request. Nếu `balance` trả về `null` (do token mới), dùng `balance_raw / 10^decimals`. |
| `GET /api/v3/onchain/wallets/{address}/pnl` | Analyst+ | 60s | **QUY TẮC CỨNG:** Bắt buộc truyền `networks=solana`. Trả về `realized_pnl_usd`, `unrealized_pnl_usd` và giá vốn trung bình theo từng token RWA trong ví. |

**Điều khoản Ghi nguồn Bắt buộc (Attribution Requirement):** Mọi thành phần giao diện hiển thị dữ liệu giá onchain, biểu đồ pool hoặc danh sách người nắm giữ từ nhóm `/onchain/*` phải hiển thị rõ logo GeckoTerminal và dòng chữ **"Powered by CoinGecko API"**.

---

## 4. ĐẶC TẢ THỰC THI GIAO DỊCH: JUPITER SWAP V2 GASLESS & ONDO ROUTING

SolRWA Terminal sử dụng Jupiter Swap V2 API (`https://api.jup.ag/swap/v2`) làm bộ định tuyến meta-aggregator duy nhất, kết hợp đồng thời thanh khoản AMM (Metis), tạo lập thị trường RFQ (JupiterZ), Dflow và OKX DEX.

### 4.1. Quy tắc Ép cặp Thanh toán Ondo Stocks (OndoRoutingGuard)

Theo đặc tả thanh khoản của Ondo Global Markets trên Solana, các token cổ phiếu của Ondo (như NVDAon, TSLAon, AAPLon) chỉ được định tuyến thanh khoản trực tiếp qua cặp USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).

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

### 4.2. Luồng Khớp lệnh 2 Bước (`/order` → `/execute`) & Tự động Gasless

**Bước 1 — Lấy báo giá & Giao dịch chưa ký (`GET https://api.jup.ag/swap/v2/order`):**
- Chi phí: 1 credit / yêu cầu.
- Tham số chính:
  - `inputMint`: Địa chỉ Mint tài sản bán (ví dụ: USDC).
  - `outputMint`: Địa chỉ Mint tài sản RWA mua (ví dụ: NVDAx hoặc NVDAon).
  - `amount`: Số lượng tính bằng Raw Base Units (đã qua kiểm duyệt của `computeSafeSellRawAmount`).
  - `taker`: Địa chỉ ví người dùng (Privy Embedded Wallet hoặc Phantom).
  - `referralAccount` & `referralFee`: Địa chỉ ví nhận hoa hồng nền tảng (50 đến 255 bps).
- Cơ chế Gasless tự động: Khi ví `taker` có số dư SOL nhỏ hơn 0.01 SOL (ví dụ ví Privy mới tạo chỉ nạp USDC), Jupiter Swap V2 tự động tài trợ phí mạng (`signatureFeePayer` khác với `taker`) và khấu trừ một phần nhỏ từ tài sản hoán đổi. BFF kiểm tra trường `signatureFeePayer !== taker` để hiển thị huy hiệu "0 SOL Gasless" trên giao diện.

**Bước 2 — Ký phía Client & Gửi thực thi (`POST https://api.jup.ag/swap/v2/execute`):**
- Chi phí: 0 credit (miễn phí).
- Người dùng ký chuỗi Base64 transaction từ Bước 1 thông qua Privy SDK (`signTransaction`) hoặc chuẩn Solana Wallet Standard.
- Client gửi về BFF và BFF chuyển tiếp tới `/swap/v2/execute`:

```json
{
  "signedTransaction": "<BASE64_SIGNED_VERSIONED_TRANSACTION>",
  "requestId": "<REQUEST_ID_FROM_ORDER_RESPONSE>"
}
```

Jupiter tự động quản lý hàng đợi ưu tiên (priority fees), gửi giao dịch qua nhiều nút RPC và trả về trạng thái `Success` kèm `signature` khi giao dịch hạ cánh trên Solana Mainnet. Ngay sau khi nhận trạng thái `Success`, BFF thực hiện **DEL khóa bộ đệm Redis của ví taker** để cập nhật số dư và PnL tức thì.

---

## 5. ĐẶC TẢ SOLANA ACTIONS & BLINKS (`/api/actions/rwa/[assetId]`)

Để hỗ trợ chia sẻ giao dịch trực tiếp trên X (Twitter), Telegram và dial.to, hệ thống triển khai chuẩn Solana Actions Specification v2 thông qua gói `@solana/actions`.

### 5.1. Yêu cầu CORS & Metadata Bắt buộc

Tất cả các route dưới `/api/actions/*` và tệp `/actions.json` tại thư mục gốc phải trả về bộ header CORS tiêu chuẩn của Solana Actions:

```typescript
import { createActionHeaders, ActionGetResponse, ActionPostResponse } from '@solana/actions';

export const ACTION_HEADERS = createActionHeaders({
  chainId: 'mainnet',
  actionVersion: '2.2.1',
});

// Bắt buộc hỗ trợ HTTP OPTIONS cho kiểm tra preflight của Blink clients
export async function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}
```

### 5.2. Hợp đồng GET & POST cho Thẻ Mua Nhanh Cổ phiếu

**`GET /api/actions/rwa/[assetId]?mint={MINT_ADDRESS}`:**
- BFF gọi `inspectRwaMintSafety` trước khi trả về metadata. Nếu token đang bị Pausable, trả về `disabled: true` kèm thông báo lý do trên thẻ Blink.
- Trả về các nút mua nhanh bằng USDC ($25, $100, $500) và ô nhập số tiền tùy chỉnh (`amount`).

**`POST /api/actions/rwa/[assetId]?mint={MINT_ADDRESS}&amount={USDC_AMOUNT}`:**
- Nhận `{ account: "<USER_PUBKEY>" }` từ Blink client.
- Áp dụng `enforceIssuerPairConstraints` (đảm bảo đầu vào là `SOLANA_USDC_MINT`).
- Gọi `GET https://api.jup.ag/swap/v2/order` với `taker = account` và trả về đối tượng `ActionPostResponse` chứa chuỗi transaction chưa ký để ví người dùng ký trực tiếp trên dòng tin mạng xã hội.

---

## 6. BẢO MẬT, TUÂN THỦ PHÁP LÝ & CHIẾN LƯỢC DỮ LIỆU TRADFI

### 6.1. Geofencing & Kiểm soát Truy cập (Edge Middleware)

- **Chặn khu vực Hoa Kỳ (US Geofencing):** Tầng Vercel/Next.js Edge Middleware kiểm tra header vị trí địa lý (`x-vercel-ip-country === 'US'`). Mọi yêu cầu tới các endpoint thực thi giao dịch (`/api/swap/*`, `/api/actions/*`) từ địa chỉ IP Hoa Kỳ bị từ chối với mã HTTP **451 Unavailable For Legal Reasons**.
- **Nhãn cảnh báo cấu trúc pháp lý:** Các token thuộc nhóm quyền tham gia khoản vay (như `tOPENAI` của Tessera) được gắn cờ `legalStructure: 'LOAN_PARTICIPATION'` trong cơ sở dữ liệu cấu hình và yêu cầu xác nhận hiển thị rõ không có quyền biểu quyết hay cổ tức.

### 6.2. Kiến trúc Hoán đổi Nguồn Giá Tham chiếu Mỹ (ReferencePriceAdapter)

Nhằm giải quyết việc Pyth Core ngừng cấp miễn phí nguồn giá cổ phiếu Mỹ ngoài giờ từ ngày 15/06/2026, hệ thống tách biệt nguồn giá tham chiếu thông qua giao diện `ReferencePriceAdapter`:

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

- **Chế độ MVP / Hackathon (`USE_COMMERCIAL_TRADFI_FEED=false`):** Sử dụng Finnhub Free API kết hợp bộ đệm Redis TTL 60s để phân loại 4 trạng thái phiên giao dịch NYSE/NASDAQ theo múi giờ `America/New_York` (ET).
- **Chế độ Thương mại (`USE_COMMERCIAL_TRADFI_FEED=true`):** Chuyển đổi qua biến môi trường sang nguồn cấp dữ liệu có giấy phép phân phối thương mại (Massive Stocks Business hoặc Pyth Pro) mà không làm thay đổi cấu trúc dữ liệu trả về cho giao diện người dùng.

---

## 7. DANH SÁCH BIẾN MÔI TRƯỜNG (ENVIRONMENT VARIABLES)

```bash
# Solana RPC & Program Configuration
SOLANA_RPC_URL="https://mainnet.helius-rpc.com/?api-key=YOUR_KEY"
NEXT_PUBLIC_SOLANA_CLUSTER="mainnet-beta"

# CoinGecko API (Server-side only)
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

# Reiy Finance Frontend Guide

How to build screens in `apps/web`. Read this file, then
[`packages/docs/design-system.md`](../../packages/docs/design-system.md), before your first UI
change. The BFF contract the UI calls is [`API.md`](API.md).

## 1. Status

The toolchain, the app foundation and the first product screen (the Command Feed home with its
asset sheet) are in place. What is done:

- Next.js 15 App Router scaffold from `create-next-app` (TypeScript, Tailwind CSS 4, `src/`).
- shadcn/ui initialized with the CLI (Radix primitives, preset Nova, Lucide icons, Geist), plus
  base components in `src/components/ui`.
- The monochrome design tokens in `src/app/globals.css`.
- Every library in section 2 installed and type-checked; React Query and Privy are wired.
- The root layout, client providers and shared helpers (section 14, tasks 1–3).
- The UI/UX Pro Max skill in `.claude/skills/ui-ux-pro-max` for design guidance.

`src/app/page.tsx` is the Command Feed home (section 14, tasks 4a and 4b).

## 2. Stack

| Concern             | Library                                                                           | Where it is used                              |
| ------------------- | --------------------------------------------------------------------------------- | --------------------------------------------- |
| Framework           | Next.js 15.5 (App Router), React 19.1                                             | Everything                                    |
| Styling             | Tailwind CSS 4, tokens in `globals.css`, `cn()` from `@/lib/utils`                | Everything                                    |
| Components          | shadcn/ui (Radix), `lucide-react` icons, `sonner` toasts                          | `src/components/ui`                           |
| Motion              | `motion` (`motion/react`)                                                         | Transitions, price tick flashes               |
| 3D                  | `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` | Landing hero only                             |
| Server state        | `@tanstack/react-query` (+ `@tanstack/react-query-devtools`)                      | All BFF REST calls                            |
| Tables / long lists | `@tanstack/react-table`, `@tanstack/react-virtual`                                | Screener, holders, balances                   |
| Forms               | `react-hook-form`, `@hookform/resolvers`, shadcn `Field`                          | Trade panel, Blink amount, settings           |
| Validation          | `zod` 4                                                                           | Form schemas, parsing BFF responses           |
| Wallets             | `@privy-io/react-auth` 3 (embedded + Phantom/Solflare/Backpack)                   | Login, wallet, signing                        |
| Solana              | `@solana/kit` 8 (+ `@solana-program/*`)                                           | Addresses, base64/bytes codecs in the browser |
| Charts              | `lightweight-charts` 5                                                            | Token chart, sparklines                       |
| Tests               | Vitest (root config), Testing Library, `jsdom`                                    | Component and hook tests                      |

`@solana/web3.js` and `@solana/actions` are installed for the BFF. Do not import them in client
components: they are large, and the browser only needs `@solana/kit`.

## 3. Folder layout

Create folders as features need them; keep this shape.

```
apps/web/src/
├── app/                      # Routes only: layouts, pages, route handlers
│   ├── (marketing)/          # Landing (3D hero lives here)
│   ├── (app)/                # Terminal: screener, token detail, portfolio
│   ├── api/                  # BFF route handlers (see API.md) — server only
│   └── globals.css           # Design tokens (shadcn token names)
├── components/
│   ├── ui/                   # shadcn CLI output. Add or update only with the CLI
│   └── <shared>/             # App-wide composites: price-card, signal-badge, attribution
├── features/<domain>/        # screener, token, trade, wallet, portfolio, blinks
│   ├── api.ts                # Query keys + query/mutation functions for the BFF
│   ├── schemas.ts            # zod schemas for forms and BFF responses
│   ├── hooks.ts              # useXxx hooks (queries, SSE subscriptions)
│   └── components/           # Feature UI
├── hooks/                    # Generic hooks (useMediaQuery, useEventSource)
├── lib/                      # utils.ts (cn), formatters, constants
└── server/                   # BFF internals — never import from client code
```

Boundaries:

- `src/server/**`, `@reiy/config`, `@reiy/cache`, `@reiy/coingecko`, `@reiy/jupiter`,
  `@reiy/solana` and `@reiy/reference-price` are server-only. Client code talks to the BFF over
  HTTP and SSE.
- `@reiy/core` holds pure types and helpers (for example `SOLANA_USDC_MINT`, `TokenSafetyReport`)
  and is safe to import in client code.
- Put `'use client'` on the smallest component that needs state, effects or browser APIs. Pages
  and layouts stay server components.

## 4. Styling

- Follow `design-system.md`: black and white, color only as signals.
- Use token classes: `bg-background`, `bg-card`, `bg-popover`, `bg-secondary`,
  `text-foreground`, `text-muted-foreground`, `border-border`, `border-border-strong`,
  `text-positive`, `text-negative`, `text-warning`, `text-info`, `ring-ring`. Never raw hex or
  Tailwind palette colors (`bg-zinc-900`, `text-green-500`).
- Signal backgrounds: `bg-positive/12`, `bg-negative/12`, `bg-warning/12`.
- Numbers: add `tabular-nums` to every price, amount and table cell.
- Labels: `font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground`.
- Merge classes with `cn()` from `@/lib/utils`.
- The app is dark only. `:root` already holds the dark palette; also put `className="dark"` on
  `<html>` so shadcn's `dark:` variants apply (first task in section 14).

## 5. shadcn/ui components

- Add components only with the CLI, from `apps/web`:
  `npx shadcn@latest add <name>`. Find names with `npx shadcn@latest search @shadcn -q <term>`.
- Treat `src/components/ui/*` as vendored. Change look through tokens and `className`, or wrap the
  component in `src/components/<shared>`. If a primitive truly needs a change, change it in one
  commit that says why.
- Forms use `Field` (this shadcn style replaced the old `Form` component) with React Hook Form.
- Toasts: mount `<Toaster />` from `@/components/ui/sonner` once in the root layout; use
  `toast.success` / `toast.error`, never bare `toast()` for outcomes.
- Tooltips need `<TooltipProvider>` once near the root.

## 6. Data fetching (REST)

- Every request goes to our BFF (`/api/...`); never call CoinGecko, Jupiter or RPC from the
  browser. Keys live on the server.
- One `QueryClient` per browser session, created in a client `Providers` component.
- Query keys: one factory per feature, for example
  `tokenKeys.safety(mint) = ['token', mint, 'safety']`.
- BFF errors have the shape `{ error: { code, message, details? } }` (see `API.md`). Parse them
  once in a shared `fetchJson` helper and throw a typed error carrying `code`, so components can
  branch on `TRADE_BLOCKED`, `ORDER_NOT_BUILDABLE` or `GEO_BLOCKED`.
- `staleTime`: match the route's `Cache-Control` (screener 60s, token info 300s, holders 600s,
  wallets 0). Never set `refetchInterval` for live data: use the SSE streams (section 7).
- After a successful `POST /api/swap/execute`, invalidate the wallet balance and PnL queries of
  the taker.
- Onchain data blocks must show the CoinGecko attribution (`attribution` field in the response).

## 7. Live data (SSE)

Live prices and mint safety come from `GET /api/stream/prices?mints=a,b` and
`GET /api/stream/safety?mint=X` (see `API.md`, "Streaming"). Rules:

- Use the browser's `EventSource`. It reconnects on its own and the BFF sends a `snapshot` on
  every connection.
- One `EventSource` per page for prices, holding the union of visible mints. Do not open one per
  card.
- Push updates into the Query cache (`queryClient.setQueryData`) or a small store, so components
  read one source.
- Close the stream on unmount and when the tab is hidden for a long time.
- Never poll as a fallback; if the stream errors, show the last value with a "stale" hint.
- Price tick animation: flash the changed digits for ≤ 400ms, skipped with reduced motion.

## 8. Forms and validation

- React Hook Form + `zodResolver(schema)`; schemas live in `features/<domain>/schemas.ts`.
- Token amounts are decimal **strings** end to end. Never convert them to `number` for math; the
  BFF does exact bigint math (see AGENTS.md invariant 1).
- Mirror the BFF rules so users get instant feedback: USDC amounts have at most 6 decimals; sell
  amounts have at most the mint's `decimals` places; Blink amounts are ≤ 10,000 USDC; Jupiter
  needs about $10 or more for gasless trades from USDC-only wallets.
- The BFF stays the source of truth: still handle its 400/409/422 answers.
- Disable the submit button and show a spinner while a request runs.

## 9. Wallets (Privy)

One wallet layer handles both embedded wallets (email/social login) and external wallets
(Phantom, Solflare, Backpack through Wallet Standard).

Provider configuration, as wired in `src/app/providers.tsx`:

```tsx
'use client';
import { PrivyProvider } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';

<PrivyProvider
  appId={process.env.NEXT_PUBLIC_PRIVY_APP_ID!}
  config={{
    appearance: { theme: 'dark', walletChainType: 'solana-only' },
    embeddedWallets: { solana: { createOnLogin: 'users-without-wallets' } },
    externalWallets: {
      solana: { connectors: toSolanaWalletConnectors(), chain: 'solana:mainnet' },
    },
  }}
>
  {children}
</PrivyProvider>;
```

Trade flow:

1. `POST /api/swap/quote` returns a base64 unsigned transaction and `gasless`.
2. Decode the base64 to bytes (`@solana/kit` codecs or `Uint8Array.from(atob(...))`).
3. Sign with Privy's `useSignTransaction` from `@privy-io/react-auth/solana`
   (`{ transaction: Uint8Array, wallet }`). **Sign only; do not send.** JupiterZ (RFQ) orders are
   partially signed by the market maker during execute.
4. Encode the signed bytes to base64 and `POST /api/swap/execute` with `requestId` and `taker`.
5. Show the result: success toast with the signature link, or the `Failed` message.

Rules:

- Never ask the user to sign when the quote returned no transaction (`422 ORDER_NOT_BUILDABLE`).
- Show the "0 SOL Gasless" badge when `gasless` is true.
- Show the safety report (permanent delegate, paused, multiplier window) next to the trade button.
- US users get `451 GEO_BLOCKED`: show a clear message, not a generic error.
- `NEXT_PUBLIC_PRIVY_APP_ID` is public by design. Never put secrets in `NEXT_PUBLIC_*`.

## 10. Charts

- Lightweight Charts in a client component: create the chart in `useEffect` with
  `createChart(container, options)`, add series with `chart.addSeries(CandlestickSeries | AreaSeries
| LineSeries | HistogramSeries, options)`, and call `chart.remove()` on cleanup.
- Read colors from CSS variables (`getComputedStyle(document.documentElement)`) so charts follow
  the tokens: candles `--positive`/`--negative`, line `--foreground`, grid `--border`, text
  `--muted-foreground`.
- Feed history from `GET /api/rwa/assets/{id}/chart` and append live points from the price
  stream.
- Resize with a `ResizeObserver`. Provide a table alternative on the detail page.

## 11. Motion and 3D

- Motion: `import { motion, useReducedMotion } from 'motion/react'`. Animate `transform` and
  `opacity` only; 150–300ms; at most two animated elements per view.
- 3D hero (landing only), as specified in `design-system.md` §6:
  - Load the canvas with `next/dynamic(() => import(...), { ssr: false })`.
  - `<Canvas dpr={[1, 2]} frameloop="demand">`, drei `Text3D` inside `Center`, a metallic
    `meshStandardMaterial` (`metalness={1}` `roughness={0.2}`) and an `Environment` preset for
    studio reflections.
  - `Text3D` needs a typeface JSON in `public/fonts/` (convert Geist; see the open decision in
    `packages/docs/frontend-setup-plan.md`).
  - Keep the real `<h1>` in the DOM; render the CSS chrome text first and swap to 3D when WebGL
    is ready. Skip 3D with reduced motion or no WebGL.

## 12. Accessibility and UX

Use the checklist in `design-system.md` §9 and §11 for every screen. Query the UI/UX Pro Max skill
when you need guidance (run from `.claude/`):

```bash
python3 skills/ui-ux-pro-max/scripts/search.py "trading terminal dark" --design-system
python3 skills/ui-ux-pro-max/scripts/search.py "table virtualize keyboard" --domain web
python3 skills/ui-ux-pro-max/scripts/search.py "form validation dialog" --stack shadcn
python3 skills/ui-ux-pro-max/scripts/search.py "suspense rerender bundle" --domain react
```

The skill's palettes are inputs; the colors in `design-system.md` win.

## 13. Testing

- Unit and component tests sit next to the code (`*.test.ts` or `*.test.tsx`) and run in the root
  Vitest setup. Add `// @vitest-environment jsdom` at the top of files that render components or
  hooks, and call Testing Library's `cleanup()` in `afterEach` (Vitest globals are off, so it does
  not run on its own).
- Use Testing Library queries by role and label; drive interaction with `user-event`.
- Fake the network at the `fetch` boundary and fake `EventSource`; never call real APIs.
- Playwright end-to-end tests come with the first complete screen; the Docker e2e suite keeps
  covering the BFF.
- Run `npm run check` before you push.

## 14. First tasks (in order)

1. **Done.** Root layout (`src/app/layout.tsx`): `className="dark"` on `<html>`, metadata
   (title, description, Open Graph, `themeColor` `#000000`), `<Providers>`, `<TooltipProvider>`
   and `<Toaster theme="dark" />` (fixed theme, so no `next-themes` provider is needed).
2. **Done.** Client `Providers` (`src/app/providers.tsx`): one `QueryClient` per browser session
   from `createQueryClient()` (`src/lib/query-client.ts`: `staleTime` 30 s, no refetch on focus,
   one retry for network errors and 5xx only, mutations never retry), React Query Devtools in
   development only, and `PrivyProvider` (section 9) when `NEXT_PUBLIC_PRIVY_APP_ID` is set.
   Without it the app renders without Privy and warns once in development; components check
   `useWalletAvailable()` (`src/hooks/use-wallet-available.ts`) before they call Privy hooks.
3. **Done.** Shared helpers:
   - `src/lib/api.ts`: `fetchJson<T>(path, init?)` returns `data`; `fetchJsonEnvelope<T>` also
     returns `attribution`. `init.json` sends a JSON body, `init.signal` aborts (the abort error
     is rethrown untouched), `init.fetch` is injectable. Every failure is a `BffError` with
     `status`, `code`, `message` and `details`; `code` is one of the API.md codes or
     `NETWORK_ERROR` (status 0), `INVALID_RESPONSE`, `UNKNOWN_ERROR`. Use `isBffError(e, code)`.
   - `src/lib/format.ts`: `formatUsd`, `formatPct` (signed, real minus sign), `formatTokenAmount`
     (decimal strings, no floats, rounds toward zero), `shortAddress` (`Xsc9…qEh`),
     `relativeTime(from, now)`.
   - `src/hooks/use-event-source.ts`: `useEventSource<Events>(url, handlers, options?)` returns
     `{ status, lastEventAt }`. It JSON-parses each event, skips data that is not JSON, keeps
     handlers in a ref, closes on unmount or `url` change, and closes after the tab is hidden
     for 5 minutes, reopening when it is visible again.
4. App shell: header with mono nav, wallet button, region notice. Partly done: the home header
   (`src/components/site-header.tsx`: wordmark, `[ TOKENIZED US STOCKS ON SOLANA ]`, wallet
   button) and footer (`site-footer.tsx`: CoinGecko attribution, "Not available to US persons").
   Still to do: mono nav once there is a second screen.
   - **4a. Done. Command Feed home (`/`).** `src/app/page.tsx` (server) renders the header, the
     hero line and `<CommandFeed>` inside `<Suspense>` (it reads the URL). Modules:
     - `features/commands/api.ts`: stream path, `commandsStreamUrl(wallet)` (adds `?wallet=` only
       for a valid base58 address), SSE event types, `MAX_VISIBLE_COMMANDS` (5).
     - `features/commands/reducer.ts`: pure `snapshot` / `upsert` / `remove` reducer. Snapshots
       replace the list in server order; an `upsert` of a known id replaces it in place, a new id
       goes last (the event carries no rank); at most 5.
     - `features/commands/hooks.ts`: `useCommandFeed(wallet)` on `/api/stream/commands` with
       `connection` = `connecting` | `live` | `reconnecting` (browser retrying, list kept and
       marked stale) | `failed` (`EventSource` closed for good, i.e. the server refused the stream
       with a 4xx/5xx) and a user-driven `retry()`. Never polls.
     - `features/commands/components`: `CommandFeed` (container: session chip, freshness, list,
       asset sheet), `CommandList` (skeleton, empty, reconnecting, error states; Motion layout
       animations ≤ 300 ms with `MotionConfig reducedMotion="user"`), memoized `CommandCard`
       (title as a stretched button so the whole card is one tab stop; one ≥ 44 px action:
       `Buy $20` / `Sell half` / `Why?`), `FeedStatus` (NYSE session chip and an "updated n s ago"
       hint that ticks with `useNow` in its own leaf component).
     - `features/wallet`: `WalletSessionProvider` / `useWalletSession()` is the only code that
       calls Privy hooks (`usePrivy`, `useWallets` from `@privy-io/react-auth/solana`). Without
       Privy it reports `unavailable` and `WalletButton` shows a disabled "Wallet not configured"
       button with a tooltip.
     - `features/market/format.ts`: `formatCompactUsd`, `formatCloseDate` (UTC, `Dec 8`),
       `formatMultiplier`, `formatUsdAmount` (decimal string, no floats), `sessionLabel`.
     - Shared: `components/section-label.tsx` (`[ LABEL ]`), `components/premium.tsx` (signed
       premium with an arrow), `components/coingecko-attribution.tsx`; generic hooks
       `hooks/use-now.ts` and `hooks/use-media-query.ts`.
   - **4b. Done. Asset sheet.** Opened from a card or its action; URL-synced with
     `?asset={assetId}&mint={mint}` (`useAssetSheetParams` in `features/assets/hooks.ts`: push on
     open, back on close when we pushed, replace when a token is picked). Right side from 768 px,
     bottom sheet below. Modules:
     - `features/assets/api.ts`: `assetKeys`, `fetchAssetDetail`, `fetchTokenQuotes` (prices and
       reserves, attribution), `fetchTokenSafety`, stream URLs.
     - `features/assets/hooks.ts`: `useAssetDetail`, `useLiveTokenQuotes(mints)` (REST, then one
       `/api/stream/prices` `EventSource` that writes into the same query entry),
       `useTokenSafety(mint)` (REST, then `/api/stream/safety` into the query cache).
     - `features/assets/token-options.ts`: pure join of tokens and quotes, premium vs the NYSE
       close, `Cheapest` / `Deepest` badges (only when two or more tokens compare).
     - `features/assets/safety-text.ts`: pure `describeSafety(report)` mapping every
       `TokenSafetyReport` field to a plain sentence; only blocking lines use `--warning`.
     - `features/assets/components`: `AssetSheet`, `TokenOptionList`, `SafetySummary`, and a trade
       placeholder (disabled button, "Trading arrives in the next step."; "Trading blocked" while
       the guard blocks the token). An asset the market-data routes do not know (the devnet demo
       asset) falls back to its command's token, price and reserve.
5. Screener (`/api/rwa/screener`, TanStack Table + Virtual, live prices via SSE).
6. Token detail: chart, safety panel, issuer tokens, holders (with attribution).
7. Trade panel: buy/sell form, quote, sign, execute, toasts.
8. Landing with the 3D chrome hero.
9. Blink share link for a token (`/api/actions/rwa/{assetId}?mint=`).

Open decisions that affect these tasks are listed in
`packages/docs/frontend-setup-plan.md`.

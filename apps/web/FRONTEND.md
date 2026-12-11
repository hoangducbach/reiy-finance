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
- The cool-neutral design tokens in `src/app/globals.css`.
- Every library in section 2 installed and type-checked; React Query and Privy are wired.
- The root layout, client providers and shared helpers (section 14, tasks 1–3).
- The UI/UX Pro Max skill in `.claude/skills/ui-ux-pro-max` for design guidance.

`src/app/page.tsx` is the Command Feed home (section 14, tasks 4a and 4b) with the trade flow
(task 7a).

## 2. Stack

| Concern             | Library                                                                           | Where it is used                               |
| ------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------- |
| Framework           | Next.js 15.5 (App Router), React 19.1                                             | Everything                                     |
| Styling             | Tailwind CSS 4, tokens in `globals.css`, `cn()` from `@/lib/utils`                | Everything                                     |
| Components          | shadcn/ui (Radix), `lucide-react` icons, `sonner` toasts                          | `src/components/ui`                            |
| Motion              | `motion` (`motion/react`)                                                         | Transitions, price tick flashes                |
| 3D                  | `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing` | Landing hero, `TokenCoin` (`components/three`) |
| Server state        | `@tanstack/react-query` (+ `@tanstack/react-query-devtools`)                      | All BFF REST calls                             |
| Tables / long lists | `@tanstack/react-table`, `@tanstack/react-virtual`                                | Screener, holders, balances                    |
| Forms               | `react-hook-form`, `@hookform/resolvers`, shadcn `Field`                          | Trade panel, Blink amount, settings            |
| Validation          | `zod` 4                                                                           | Form schemas, parsing BFF responses            |
| Wallets             | `@privy-io/react-auth` 3 (embedded + Phantom/Solflare/Backpack)                   | Login, wallet, signing                         |
| Solana              | `@solana/kit` 8 (+ `@solana-program/*`)                                           | Addresses, base64/bytes codecs in the browser  |
| Charts              | `lightweight-charts` 5                                                            | Token chart, sparklines                        |
| Tests               | Vitest (root config), Testing Library, `jsdom`                                    | Component and hook tests                       |

`@solana/web3.js` and `@solana/actions` are installed for the BFF. Do not import them in client
components: they are large, and the browser only needs `@solana/kit`.

## 3. Folder layout

Create folders as features need them; keep this shape.

```
apps/web/src/
├── app/                      # Routes only: layouts, pages, route handlers
│   ├── (marketing)/          # Landing
│   ├── (app)/                # Terminal: screener, token detail, portfolio
│   ├── api/                  # BFF route handlers (see API.md) — server only
│   └── globals.css           # Design tokens (shadcn token names)
├── components/
│   ├── ui/                   # shadcn CLI output. Add or update only with the CLI
│   ├── three/                # R3F scenes, their lazy boundary and 2D fallbacks (section 11)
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
- Trading surfaces (asset sheet, trade dialog; `design-system.md` §7.1): `TradeBackdrop`
  (`src/components/trade-backdrop.tsx`, the lit pure-dark backdrop; `rays` for Magic UI light
  rays) as the first child of an isolated surface; `GlassControl` (`src/components/glass.tsx`)
  wraps a control in Aceternity `LiquidGlass` with token fallbacks and the focus outline (`tone`
  `clear` or `bright`); `FROSTED_PANEL` and `TRANSLUCENT_PANEL` are the card classes. Liquid glass
  only on controls. Tests that render glass call `stubLiquidGlass()` from
  `src/components/test-glass.ts` (jsdom has no `ResizeObserver` or backdrop filters).
- Logos: `AssetLogo` (`src/components/asset-logo.tsx`, built on `Avatar`) renders a stock logo
  with an optional issuer badge and a ticker-letter fallback; it is decorative unless given a
  `label`. In features use `AssetTokenLogo` (`features/assets/components`), which looks up the
  issuer badge through `GET /api/rwa/issuers/{id}` (`useIssuerLogo`, one query per issuer). Only
  `https:` URLs are rendered (`httpsImageUrl` from `@reiy/core`). Logos on a CORS-safe host load
  with `crossOrigin="anonymous"`, the same mode as the coin texture: Chrome would otherwise reuse
  the no-CORS copy from its image cache and the texture request would fail. Tests stub image loading with
  `stubImageLoading()` from `src/components/test-images.ts` (jsdom never loads images).

- Landing (`src/components/landing`, `design-system.md` §7.2): `HeroFlip`, `HeroCta`,
  `LogoCloud` (stocks from `GET /api/rwa/screener?asset_type=stock&issuer=xstocks-ecosystem`,
  issuer logos through `useIssuerLogo`), `WhyReiy` (Aceternity bento), `DecodeSection`
  (`EncryptedText` rows over a real `<dl>`), `HowItWorks`, `FinalCta`, `RevealHeading` (an
  `sr-only` `<h2>` plus `TextGenerateEffect` once on view), `Eyebrow`, and the line art in
  `illustrations/` (`LineArt`, `Draw`, `Dot`). `usePrefersReducedMotion()` is the hydration-safe
  reduced-motion check; `scrollToCommands` scrolls to and focuses `#commands`. Below-the-fold
  sections load through `next/dynamic` in `app/page.tsx`. Tests stub the browser with
  `stubLandingBrowser()` (`landing/test-env.ts`: everything in view, optional reduced motion).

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
- CoinGecko attribution is shown once, in the site footer on every page. Do not repeat it next to
  onchain data blocks.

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

Provider configuration, as wired in `src/features/wallet/privy-bridge.tsx` (the only module that
imports `@privy-io/*`; see "Loading" below):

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

Loading: Privy is not part of the first load. `WalletSessionProvider`
(`src/features/wallet/wallet-session.tsx`, mounted once by `Providers`) reaches the bridge only
through `lazy(() => import('./privy-bridge'))`, so webpack puts the SDK in its own chunk. The
chunk is fetched when the user signs in or starts a trade (and preloaded on hover or focus of
the wallet button), or right after hydration for a returning user (`localStorage`
`reiy:wallet-session`, set while a Privy session exists). The bridge mounts `PrivyProvider`
**beside** the app, not around it, so the app tree never remounts when Privy arrives, and it
reports the session up through callbacks. A failed load is caught by an error boundary; the next
click tries again. Never import `@privy-io/*` anywhere else: one static import would pull the SDK
back into the first load.

Components read `useWalletSession()`: `status`, `address`, `login(): Promise<void>` (loads Privy,
opens its login; resolves when signed in, rejects when the user leaves), `logout`,
`signTransaction(bytes, owner): Promise<Uint8Array>` and `preload()`.

Trade flow (`src/features/trade`):

1. `POST /api/commands/prepare` (command actions, or the asset sheet's buy of the command's own
   token) or `POST /api/swap/quote` (any other token in the asset sheet, `issuer` =
   `issuer_details.id`) returns a base64 unsigned transaction and `gasless`.
2. Decode the base64 to bytes (`features/trade/base64.ts`).
3. Sign with Privy's `useSignTransaction()` from `@privy-io/react-auth/solana`:
   `signTransaction({ transaction, wallet, chain: 'solana:mainnet', options })` with
   `transaction: Uint8Array` and `options = { uiOptions: { showWalletUIs: false } }` resolves to
   `{ signedTransaction: Uint8Array }`. `wallet` is the `ConnectedStandardSolanaWallet` from
   `useWallets()` whose `address` is the order's `taker` (embedded or external). **Sign only; do
   not send.** JupiterZ (RFQ) orders are partially signed by the market maker during execute.
   Privy's own embedded-wallet screen is off because it would open under the focus-trapped
   trade dialog; the dialog is the review step.
4. Encode the signed bytes to base64 and `POST /api/swap/execute` with `requestId` and `taker`.
5. Show the result: success toast with the Solscan link (and invalidate `walletKeys.all(taker)`),
   or the `Failed` message in an error toast.

Radix dialogs trap focus and pointer events, which would block Privy's login modal. So the trade
dialog stays closed (state `login`) and the asset sheet is hidden (`suspended`, its URL kept)
while the login is open; the flow continues once the wallet address is known.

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

### 3D components

`src/components/three` holds every 3D scene (rules and look in `design-system.md` §6). Use the
exported components; do not create other canvases.

| Export                                                                                           | Use                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HeroWordmark({ className })`                                                                    | Landing chrome "REIY". Give it a fixed height (`h-36 sm:h-48 md:h-64`).                                                                                                                                                                                                      |
| `TokenCoin({ symbol, imageUrl?, size?, spinOnMount?, interactive?, className?, 'aria-label'? })` | Chrome coin with the ticker. `size`: `sm` 56px, `md` 96px, `lg` 160px. `spinOnMount` for the success state; `interactive={false}` to decorate. `imageUrl`: stock logo on the faces when its host is in `CORS_IMAGE_HOSTS` (`src/lib/cors-images.ts`), ticker only otherwise. |
| `HeroAtmosphere()`                                                                               | The hero's light: spotlight glow, monochrome Aceternity `Spotlight`, Magic UI `Particles` (off under reduced motion).                                                                                                                                                        |
| `ChromeText`, `CHROME_TEXT_CLASS`                                                                | 2D chrome text from tokens; decorative or display sizes only (its dark band is under 4.5:1).                                                                                                                                                                                 |
| `GlobeStage(props)` (via `GlobeView` in `features/globe`)                                        | The Globe mode's dotted 3D globe. Only `features/globe/globe-view.tsx` uses it; it passes pins, the active pin and callbacks, and draws the HUD itself.                                                                                                                      |

How they load:

- `hero-wordmark.tsx` and `token-coin.tsx` are light client components. They render the 2D
  fallback and reach the scene only through `lazy(() => import('./…-scene'))` inside `ThreeStage`.
  Never import `*-scene.tsx`, `chrome-canvas.tsx` or `fitted-text.tsx` (the files that import
  three) from anywhere else: one static import puts three in the first load.
- `ThreeStage` (`useThreeGate`) opens after hydration when the box nears the viewport, the page
  is idle and `detectWebGL()` is true. It passes `{ animate, active, smallScreen, onReady }` to the
  scene, fades the fallback after the first frame and keeps the fallback for good if the scene
  throws (lost context, missing font).
- `spin.ts` is the pure rotation model (drag, inertia, settle, arrow keys); test motion there.
- Tests mock the scene module and `./webgl` (jsdom has no WebGL); see `hero-wordmark.test.tsx`.

The globe's land dots are generated, not fetched from a third party: `node scripts/build-globe-dots.ts`
samples Natural Earth land (the `world-atlas` package) on a Fibonacci sphere and writes
`public/data/globe-dots.json` (base64 int16 lat/lng pairs, about 37 KB). Rerun it only when the
sampling changes. Headquarters coordinates are the curated list in
`features/globe/hq-locations.ts`; add an asset there by its CoinGecko RWA id.

The typeface JSON was converted from `geist` 1.9.2 (`dist/fonts/geist-sans/Geist-SemiBold.ttf`)
with opentype.js 1.3.4 and the algorithm of three's `TTFLoader`, keeping code points 0x20–0x7E
and dropping the name table except copyright, version and license. To add glyphs, rerun that
conversion and keep `OFL.txt` next to the file. Do not use `TTFLoader` at runtime: in three 0.187
it imports opentype.js from a CDN.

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
   development only, and `WalletSessionProvider` (section 9), which loads Privy on demand when
   `NEXT_PUBLIC_PRIVY_APP_ID` is set. Without it the session is `unavailable` and the app warns
   once in development. `useWalletAvailable()` (`src/hooks/use-wallet-available.ts`) still says
   whether wallets are configured.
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
   The mono nav (`Home`, `App`, `aria-current` on the current page) is in the header; the
   Command Deck is section 15.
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
       asset sheet, trade dialog), `CommandList` (skeleton, empty, reconnecting, error states;
       Motion layout animations ≤ 300 ms with `MotionConfig reducedMotion="user"`), memoized
       `CommandCard` (title as a stretched button that opens the asset sheet, so the whole card is
       one tab stop; one ≥ 44 px action: `Buy $20` / `Sell half` start the trade, `Why?` opens
       the sheet). A buy command's discount reads neutrally, muted with the arrow
       (`↘ 1.0% below NYSE close Dec 8`, `formatPremiumRelative`); red and green stay for real
       moves such as `off_hours_gap`. `FeedStatus` (NYSE session chip and an "updated n s ago"
       hint that ticks with `useNow` in its own leaf component).
     - `features/wallet`: `WalletSessionProvider` / `useWalletSession()` (section 9, lazy Privy),
       `privy-bridge.tsx` (the only Privy importer), `types.ts`, `api.ts` (`walletKeys`). Without
       Privy the session is `unavailable` and `WalletButton` shows a disabled "Wallet not
       configured" button with a tooltip.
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
     - `features/assets/components`: `AssetSheet`, `TokenOptionList`, `SafetySummary`, and the
       trade area (`SheetTradePanel`, task 7a). An asset the market-data routes do not know (the
       devnet demo asset) falls back to its command's token, price and reserve.
5. Screener (`/api/rwa/screener`, TanStack Table + Virtual, live prices via SSE).
6. Token detail: chart, safety panel, issuer tokens, holders (with attribution).
7. Trade panel: buy/sell form, quote, sign, execute, toasts.
   - **7a. Done. Trade flow (`features/trade`).** Started from a command card's action
     (`Buy $20` → amount step → `prepare`; `Sell half` → `prepare` at once) or from the asset
     sheet's trade area (amount → review; the command's own token goes through `prepare`, any
     other token through `swap/quote`). Asset-sheet sells are not built yet. Modules:
     - `amount.ts`: `checkUsdcAmount` (BFF rules: decimal string, > 0, ≤ 6 decimals; warns under
       $10, the gasless minimum), `decimalToRaw`, `rawToDecimal` (string and bigint maths only).
       `schemas.ts` wraps it in zod for React Hook Form.
     - `base64.ts`: `base64ToBytes` (strict, padded, like the BFF) and `bytesToBase64`.
     - `api.ts`: response types, `requestTradeQuote` (rejects an answer without a transaction as
       `ORDER_NOT_BUILDABLE`, so nothing unsignable reaches the wallet), `executeTrade`,
       `solscanTxUrl`, `isTradableAsset` (the devnet demo asset never is).
     - `errors.ts`: `describeTradeError` maps every BFF code (with `details.reason`,
       `details.blockReason`, `details.current`, `details.signature`) to a title, a sentence and
       one recovery: `retry`, `edit-amount`, `see-commands` or `none`. A trade that may have
       landed (`UPSTREAM_ERROR` with a signature, a lost connection while executing) links the
       signature and never offers a retry. `describeSignError`, `describeExecuteFailure`.
     - `machine.ts`: pure `tradeReducer`: `idle → [login] → [amount] → preparing → confirming →
signing → executing → done`, with `expired` (new quote), `stale` (`COMMAND_STALE`),
       `failed`, and a declined signature back to `confirming`. Illegal events are ignored; it
       cannot close or restart while signing or executing; only a `confirming` quote with a
       transaction can be signed.
     - `use-trade-flow.ts`: runs the machine: requests (aborted on close, late answers dropped,
       never retried), sign-in continuation, expiry 2 s before Jupiter's `expireAt` (Unix
       seconds; a quote already expired on arrival means a wrong device clock, so its countdown
       is dropped), sign → execute, toasts, wallet query invalidation.
     - `components`: `TradeDialog` (one dialog for every state; buttons disabled with spinners
       while requests run), `TradeConfirmation` (pay / get from decimal strings, explanation,
       alternatives with skip reasons, `0 SOL Gasless`, fee, route, countdown, safety lines),
       `AmountForm` (with the $10 / $20 / $50 / $100 quick amounts, `QUICK_AMOUNTS_USDC`),
       `SheetTradePanel` (read-only preview with "Wallet not configured" when
       Privy is not set up; "Trading blocked" while the guard blocks the token),
       `TokenCoinSlot` (the coin with its pool of light; `glint` lights the success state).
8. Landing with the 3D chrome hero. Partly done: the hero on `/` (chrome wordmark, atmosphere)
   and `TokenCoin` for the trade confirmation and success states (to be wired in
   `features/trade`).
9. Blink share link for a token (`/api/actions/rwa/{assetId}?mint=`).

Open decisions that affect these tasks are listed in
`packages/docs/frontend-setup-plan.md`.

## 15. Command Deck (`/app`)

The app screen. `src/app/app/page.tsx` (server) renders `<CommandDeck>` (`features/deck`) inside
`<Suspense>`; `loading.tsx` and `error.tsx` sit next to it. Look and contrast rules are in
`design-system.md` §7.3.

Layout (≥ 1024 px): fixed `SiteHeader wide` with the mode switch in its centre slot; a left rail
(`DeckRail`: COMMANDS, WATCHLIST, HOLDINGS, ALERTS with boxed counts, then the NYSE session, the
freshness hint and the key hints); the stage; a right "You" column (`YouPanel`). Below 1024 px the
rail is a liquid-glass bottom dock (`DeckDock`, safe-area padding) and "You" opens as a bottom
sheet from HOLDINGS. Both layouts are in the DOM and switched with CSS, so there is no hydration
flash. Globe mode (`view=globe`) has its own desktop layout (`data-deck-layout="immersive"`): the
page is one screen (`lg:h-dvh`, no scroll), `GlobeView` fixes the canvas under the header, and the
deck floats the rail (with the feed status) and "You" at the left edge and a compact footer
(attribution) in the bottom-right corner, each a `GlassPanel` marked `data-globe-panel`; the HUD
card keeps clear of every marked panel (`features/globe/hud-placement.ts`). The deck passes its
Command Feed to `GlobeView`, so Globe mode opens no second stream. A skip link jumps to `#deck-main`; the page has one (visually hidden) `h1`.

Modes live in `?view=` (`commands` default, `markets`, `globe`; `useDeckView`, `router.replace`,
other params kept so the asset sheet's `?asset=&mint=` still works). The switch is a WAI-ARIA
tablist (← → Home End) that controls the `#deck-stage` tabpanel.

| Widget          | Data                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| Stage and queue | `useCommandFeed` (SSE `/api/stream/commands`; live prices arrive as `upsert`s)                                      |
| Stage chart     | `GET /api/rwa/assets/{id}/chart?days=1` plus the command's live price; two-point close → price line without history |
| Stage safety    | `useTokenSafety` (REST, then SSE `/api/stream/safety`)                                                              |
| Markets         | `GET /api/rwa/watchlist` (the hub's watchlist, top 50) joined with the feed; screener only as a fallback            |
| You             | `GET /api/rwa/wallets/{address}/balances` and `/pnl` under `walletKeys` (invalidated after a swap)                  |
| Globe           | `GlobeView` from `features/globe`, loaded with `next/dynamic` (`ssr: false`)                                        |

Markets rows come from `useMarketRows`: every asset of the command hub's watchlist has its token
(the feed's display token, else a blocked one, else the deepest pool), price, vs close,
liquidity and safety; the feed's commands override their asset because pushes are newer. The
watchlist query has no interval: it refetches on window focus and on Command Feed events once it
is older than its 15 s stale time (a cold hub's `503` is retried every 5 s, three times). Only
when the watchlist fails does the deck read `/api/rwa/screener`, whose rows have no token data
(`—`, safety "At trade"). The Globe uses the same watchlist for vs close, price and safety of
pins without a command.

Keyboard (Commands view, off while a dialog or sheet is open and inside inputs, tabs and menus):
J or ↓ next, K or ↑ previous, Enter the stage's primary action (Enter on a focused control keeps
its own meaning), B buy. A selection change is announced once in a polite live region; price
ticks are not.

Actions reuse the feed's flow: buy and sell call `useTradeFlow().start` (TradeDialog), "Why?" and
`view` commands open `AssetSheet`; Markets rows, heat tiles and globe pins open `AssetSheet`.

Motion: `MotionConfig reducedMotion="user"`; the stage swaps with a spring (`LAYOUT_SPRING`) under
`AnimatePresence mode="popLayout"`, the logo travels between row and stage (`layoutId`), queue rows
animate with `layout`. The leaving stage copy is `inert` and `aria-hidden`. Under reduced motion
there is no entrance, exit or logo travel.

Tests: `features/deck/*.test.ts` (pure: view, why sentence, chart geometry, market rows, wallet
summary, selection), `features/globe/hud-placement.test.ts` (card above or below, clamping,
panels, follow step), `features/globe/globe-view.test.tsx` (placement from scene frames, smooth
follow, reduced motion, list toggle) and `components/command-deck.test.tsx` (fake `EventSource`, a URL store behind
`next/navigation`, `next/dynamic` and `TokenCoin` mocked).

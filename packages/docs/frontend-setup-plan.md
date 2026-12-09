# Frontend Setup Plan

How the frontend toolchain of `apps/web` is set up. Scope: **setup only**. No screens, components
of our own, providers or hooks are written in this step; feature work starts from the docs in
`apps/web/FRONTEND.md`.

## Rules for this setup

- Every framework and library is added through its official CLI or `npm install -w @reiy/web`.
  No hand-written scaffolds, no hand-edited `package.json`.
- Generated files are committed as their own commits, separate from any later edit.
- The only hand-written changes are documentation and the color tokens the design system defines
  (shadcn's CLI owns the token file and expects teams to edit it).
- Versions are pinned to the current stable majors, checked on 2026-12-09.

## Stack

| Concern              | Choice                                                                                                      | Version         | Why                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------- |
| Framework            | Next.js App Router (already scaffolded)                                                                     | 15.5            | Spec stack; the BFF already lives here                                                                          |
| UI runtime           | React                                                                                                       | 19.1            | Scaffold default; R3F 9 supports `>=19 <19.4`                                                                   |
| Styling              | Tailwind CSS (already scaffolded)                                                                           | 4               | Tokens as CSS variables, no runtime cost                                                                        |
| Components           | shadcn/ui (`npx shadcn@latest init` / `add`)                                                                | CLI 4           | Code lives in the repo, Radix accessibility, themeable to monochrome                                            |
| Icons                | lucide-react (installed by shadcn)                                                                          | 1               | One icon set                                                                                                    |
| Motion               | `motion`                                                                                                    | 15              | Declarative transitions, reduced-motion support                                                                 |
| 3D                   | `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`                           | 0.187, 9, 10, 3 | Interactive chrome headline on the landing                                                                      |
| Server state         | `@tanstack/react-query` (+ devtools)                                                                        | 5               | Caching and request state for BFF REST calls                                                                    |
| Tables               | `@tanstack/react-table`                                                                                     | 9               | Headless screener table                                                                                         |
| Virtualization       | `@tanstack/react-virtual`                                                                                   | 3               | Long screener and holder lists                                                                                  |
| Forms                | `react-hook-form` + `@hookform/resolvers`                                                                   | 7, 7            | shadcn `Form` is built on it                                                                                    |
| Validation           | `zod`                                                                                                       | 4               | Same library as the BFF; shared schemas                                                                         |
| Wallets              | `@privy-io/react-auth`                                                                                      | 3               | Embedded wallets (email/social login) and external Solana wallets (Phantom, Solflare, Backpack) through one API |
| Solana SDKs          | `@solana/kit`, `@solana-program/system`, `@solana-program/token`, `@solana-program/memo`, `@solana/web3.js` | 8, …, 1         | Privy's Solana peer deps; web3.js is already used by the BFF                                                    |
| Charts               | `lightweight-charts`                                                                                        | 5               | Trading-grade candles and lines, small bundle                                                                   |
| Toasts               | `sonner` (via shadcn)                                                                                       | —               | Semantic success/error toasts                                                                                   |
| Unit/component tests | Vitest (root) + `@testing-library/react` + `@testing-library/user-event` + `jsdom`                          | —               | Same runner as the rest of the repo                                                                             |
| Browser tests        | Playwright (later, with the first screen)                                                                   | —               | Already available in CI images                                                                                  |
| Design guidance      | UI/UX Pro Max skill (`npx uipro-cli init --ai claude --offline`)                                            | 2.2.3           | Agents query its style, UX and stack rules                                                                      |

Phantom is covered by Privy's external wallet connectors (Wallet Standard), so no separate wallet
adapter package is installed. A second wallet layer would duplicate connection state.

Live data (prices, mint safety) uses the browser's built-in `EventSource` against the BFF SSE
routes. No client polling and no extra realtime library.

## Steps

1. Install the UI/UX Pro Max skill with its CLI and generate the design system
   (`packages/docs/design-system.md`). **Done before setup.**
2. `npx shadcn@latest init` in `apps/web` (base color neutral, CSS variables). Commit the output.
3. `npx shadcn@latest add` the base components the first screens need: button, card, badge,
   input, label, form, select, tabs, toggle-group, dialog, sheet, dropdown-menu, tooltip,
   separator, skeleton, table, sonner, scroll-area. Commit the output.
4. `npm install -w @reiy/web` the runtime libraries in the table, then the dev/test libraries.
   One commit per group.
5. Apply the design-system tokens to the shadcn token file (`globals.css`): monochrome base,
   highlight tokens, radius. This is the one allowed edit; it is token values only.
6. Verify: `npm run check`, `next build`, and the Docker e2e suite still pass.
7. Write `apps/web/FRONTEND.md`: structure, conventions and how each library is meant to be used,
   so other developers and agents can start building screens.

## Not in this step

- Providers (`QueryClientProvider`, `PrivyProvider`), hooks, pages, the 3D hero, chart wrappers.
- Privy app configuration (needs `NEXT_PUBLIC_PRIVY_APP_ID` from the Privy dashboard).
- Playwright config (added with the first real screen).

## Open decisions

- **Swap issuer field:** the quote API only accepts `xstocks | ondo | tessera | oro`, while
  CoinGecko lists Solana tokens from more issuers (Backpack, Securitize). Proposal: accept any
  CoinGecko issuer id and keep the USDC rule for Ondo. Needed before the trade panel is built.
- **Typeface for 3D text:** `Text3D` needs a typeface JSON. Converting Geist (OFL licensed) with
  facetype.js is the plan; confirm before the hero is built.

# Reiy Finance Design System

The visual language for the Reiy Finance frontend. Read it before you build any screen. The
tokens in `apps/web/src/app/globals.css` implement it; when this file and the CSS disagree, fix
one of them in the same change.

Inputs:

- The team's reference boards: the xAI "Colossus" landing (black canvas, spotlight from the top,
  chrome headline, mono labels), a dark price-card set, the Byblocks studio page and the Walbi
  trading landing.
- The UI/UX Pro Max skill (`.claude/skills/ui-ux-pro-max`): its design-system run for "fintech
  trading terminal, dark, minimal, monochrome" picked the **Dark Mode (OLED)** style with a
  **minimal single-column** landing pattern, plus its accessibility, motion and chart guidelines.
  We kept its structure and rules and replaced its slate/green palette with the monochrome palette
  below, as the team asked.

## 1. Principles

1. **Black and white first.** The interface is monochrome. Color appears only as a signal (price
   up or down, warning, error) or as a rare highlight. If a screen looks colorful, it is wrong.
2. **Quiet until it matters.** Large type, lots of space, few elements per view. One focal point
   per screen: the chrome headline on the landing, the price on a token card, the order button in
   the trade panel.
3. **Mystery through light, not decoration.** Depth comes from light: a spotlight, a soft radial
   glow, a metallic reflection. No drop-shadow stacks, no borders on everything, no illustrations.
4. **Data is the hero in the app.** Outside the landing hero, numbers and charts carry the screen.
   Typography and alignment do the work; chrome effects stay on the landing.
5. **Accessible by default.** Contrast, focus, motion and touch rules below are requirements, not
   polish.

## 2. Color

### 2.1 Base palette (monochrome)

Neutral grays with no blue or warm tint. All values are for the dark theme; there is no light
theme in the MVP.

| Token                  | Hex       | Use                                                           |
| ---------------------- | --------- | ------------------------------------------------------------- |
| `--background`         | `#000000` | Page canvas (OLED black)                                      |
| `--surface-1`          | `#0A0A0A` | Cards, panels                                                 |
| `--surface-2`          | `#121212` | Raised surfaces: popovers, dialogs, hovered rows              |
| `--surface-3`          | `#1A1A1A` | Inputs, segmented controls, chips                             |
| `--border`             | `#232323` | Hairline dividers and card edges (1px)                        |
| `--border-strong`      | `#3A3A3A` | Focusable control outlines, active tabs                       |
| `--foreground`         | `#F5F5F5` | Primary text, headings, key numbers                           |
| `--muted-foreground`   | `#8A8A8A` | Secondary text, labels, axis ticks (≥ 4.5:1 on `--surface-1`) |
| `--subtle`             | `#5A5A5A` | Disabled text, placeholders (never for required information)  |
| `--primary`            | `#FFFFFF` | Primary button fill (black text on white)                     |
| `--primary-foreground` | `#000000` | Text on primary                                               |

In code the palette lives in `apps/web/src/app/globals.css` under shadcn's token names:
`--surface-1` is `--card`, `--surface-2` is `--popover` and `--muted`, `--surface-3` is
`--secondary` and `--accent`, and `--border-strong` is also `--input`. Use the Tailwind classes
(`bg-card`, `text-muted-foreground`, `border-border`, `text-positive`, ...), never raw hex.

Primary actions are white buttons with black text. Secondary actions are outlined with
`--border-strong` and white text. There is no brand hue.

### 2.2 Highlights (signals only)

| Token        | Hex       | Meaning                                                                    |
| ------------ | --------- | -------------------------------------------------------------------------- |
| `--positive` | `#4ADE80` | Price up, profit, success toast, "0 SOL Gasless" badge                     |
| `--negative` | `#F87171` | Price down, loss, error toast, failed trade                                |
| `--warning`  | `#FBBF24` | `TRADE_BLOCKED` (paused mint, multiplier window), stale data               |
| `--info`     | `#A3A3FF` | Rare emphasis: sparkline markers, selected chart point, links in long text |

Rules:

- Highlights never fill large areas. Use them for text, 1–2px lines, small badges at 10–16%
  opacity backgrounds (`color-mix(in oklab, var(--positive) 12%, transparent)`), or chart strokes.
- Never encode meaning with color alone: pair green/red with a sign (`+1.09%`, `−2.01%`) and an
  arrow icon, as in the price-card reference.
- One highlight color per component at a time, except charts that show both directions.

### 2.3 Light effects

| Effect           | Recipe                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spotlight        | `radial-gradient(60% 40% at 50% 0%, rgb(255 255 255 / 0.16), transparent 70%)` on the hero                                                                  |
| Card glow        | `radial-gradient(40% 60% at 0% 30%, color-mix(in oklab, var(--signal) 14%, transparent), transparent)` behind a price card, tinted by its direction         |
| Chrome text (2D) | `background: linear-gradient(180deg, #FFFFFF 0%, #9A9A9A 45%, #2A2A2A 55%, #D9D9D9 100%); background-clip: text; color: transparent`                        |
| Chrome text (3D) | React Three Fiber `Text3D` with a metallic `MeshStandardMaterial` (`metalness: 1`, `roughness: 0.15–0.3`) lit by an HDR studio `Environment`; see section 6 |
| Grain            | Optional 2–4% opacity noise overlay on hero backgrounds only                                                                                                |

## 3. Typography

| Role              | Font       | Notes                                                                                                                 |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Display / hero    | Geist      | Weight 200–300, tracking −0.04em, 64–160px. Used with the chrome effect                                               |
| Headings          | Geist      | Weight 400–500, tracking −0.02em                                                                                      |
| Body              | Geist      | 16px minimum on mobile, line-height 1.5–1.6, max 70 characters/line                                                   |
| Numbers           | Geist      | `font-variant-numeric: tabular-nums` for every price, amount and table column                                         |
| Labels / nav      | Geist Mono | Uppercase, 11–12px, tracking 0.12–0.2em, `--muted-foreground`. Bracketed section labels like `[ TOKENIZED EQUITIES ]` |
| Addresses, hashes | Geist Mono | Truncate in the middle: `Xsc9…qEh`                                                                                    |

Both fonts load through `next/font` (`geist` from the create-next-app scaffold). No other font
families. The UI/UX Pro Max run suggested Inter; Geist gives the same neutral Swiss feel and pairs
with a matching mono, which the references rely on.

Type scale (rem): 0.75, 0.875, 1, 1.125, 1.5, 2, 3, 4.5, 6, 9. Price figures on cards use 2–3rem
with the decimal part in `--muted-foreground` (see the price-card reference).

## 4. Layout and spacing

- Spacing scale: Tailwind's 4px base. Prefer 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Radius: `--radius: 10px` (shadcn base). Inputs and buttons use `rounded-lg` (10px), cards
  `rounded-2xl` (18px, the price-card reference), pills and badges `rounded-full`.
- Grid: 12 columns, max content width 1440px, 24px gutters; 4 columns on mobile.
- Breakpoints to check: 375, 768, 1024, 1440px. No horizontal scrolling except inside data tables.
- Landing pattern (from the skill): minimal single column, one large CTA, hero → short
  description → max 3 benefits → CTA → footer.
- App pattern: terminal layout with a left token list or screener, a center chart, a right trade
  panel; collapses to stacked tabs on mobile.
- Z-index scale: 0 base, 10 sticky headers, 20 dropdowns, 30 drawers/sheets, 40 dialogs, 50
  toasts. Nothing else.

## 5. Motion

- Library: Motion (`motion/react`).
- Durations: 150–200ms for hovers and presses, 250–300ms for panels and dialogs, up to 600ms for
  the hero reveal. Ease-out when entering, ease-in when leaving; never linear for UI.
- Animate only `transform` and `opacity`.
- One or two animated elements per view. Continuous motion is allowed only for live data (a price
  tick flash of ≤ 400ms) and loading states.
- Price ticks: flash the changed digits with the signal color, then fade back to
  `--foreground`. Never blink the whole card.
- Respect `prefers-reduced-motion`: disable the spotlight drift, 3D auto-rotation, parallax and
  tick flashes; keep instant state changes.

## 6. 3D: interactive chrome type

The landing hero uses React Three Fiber so the metallic headline reacts to the pointer.

- Stack: `three`, `@react-three/fiber`, `@react-three/drei` (`Text3D`, `Center`,
  `Environment`, `Float`), optional `@react-three/postprocessing` (subtle bloom only).
- Look: polished chrome (`metalness: 1`, `roughness: 0.2`), black background, a studio HDR so the
  reflections read as white/grey bands like the Colossus reference.
- Interaction: tilt toward the pointer by at most ±8°, eased; no spinning. Idle "breathing" light
  is optional and disabled with reduced motion.
- Performance budget: load the canvas with `next/dynamic` (`ssr: false`) only on the landing,
  cap DPR at 2, use `frameloop="demand"` when idle, keep the hero under 300 KB of JS on top of the
  page and the font JSON under 150 KB.
- Fallback: the 2D CSS chrome text (section 2.3) renders first and stays when WebGL is
  unavailable, on low-power devices, or with reduced motion. The 3D canvas is decoration; the
  real `<h1>` stays in the DOM for SEO and screen readers.
- Use 3D only in the landing hero. App screens stay 2D.

## 7. Components

Built with shadcn/ui (Radix primitives), styled only through the tokens above.

| Component      | Rules                                                                                                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button         | Primary: white fill, black text. Secondary: outline. Ghost for toolbars. Min height 44px on touch. Show a spinner and disable while an async action runs                                                  |
| Price card     | `--surface-1`, 16px radius, pair label in mono (`NVDAX/USDC`), name, price with muted decimals, change pill with arrow + sign, sparkline with a signal-tinted area fill and glow                          |
| Badge          | Pill, 10–16% tinted background. Variants: issuer (neutral), `Gasless` (positive), `Paused` / `Multiplier window` (warning), `Loan participation` (warning), `Permanent delegate` (neutral with info icon) |
| Table/screener | Sticky header, tabular numbers, right-aligned numbers, row hover `--surface-2`, virtualized past 100 rows                                                                                                 |
| Trade panel    | Buy/Sell segmented control, amount input with max button, quote summary, safety status line, one primary button                                                                                           |
| Toasts         | `sonner` with semantic variants (`toast.success`, `toast.error`); include the transaction signature link on success                                                                                       |
| Dialogs/sheets | Wallet connect, order review. Focus trapped, Escape closes                                                                                                                                                |
| Attribution    | Every block that shows CoinGecko `/onchain/*` data shows the GeckoTerminal logo and "Powered by CoinGecko API"                                                                                            |

Icons: Lucide only (installed by shadcn). No emoji as icons.

## 8. Charts

- Library: TradingView Lightweight Charts.
- Candles: up `--positive`, down `--negative`, wicks the same at 60% opacity; volume bars at 40%
  opacity below.
- Line/area: `--foreground` line, gradient fill to transparent; sparkline on cards tinted by the
  24h direction.
- Grid lines `--border` at 50% opacity, axis text `--muted-foreground` in Geist Mono 11px.
- Crosshair white at 40%. Markers (as in the price-card reference) use `--info`.
- Provide a table alternative (OHLC values) for accessibility on the detail page.

## 9. Accessibility checklist

- Text contrast ≥ 4.5:1 (body) and ≥ 3:1 (large text, icons). `--muted-foreground` on black is
  ~5.9:1; do not go darker for information.
- Visible focus: 2px `--foreground` outline with 2px offset on every interactive element.
- Touch targets ≥ 44×44px; `cursor-pointer` on everything clickable.
- Labels on every input; errors shown next to the field and announced.
- Icon-only buttons have `aria-label`.
- Live prices use `aria-live="off"` by default (no screen-reader flood); the selected token's
  price can opt in to `polite` updates throttled to ≥ 5s.
- Reserve space for async content (skeletons) to avoid layout shift.

## 10. Anti-patterns

- Light backgrounds or white page sections.
- Brand-colored buttons, gradients across large areas, neon everywhere.
- Color as the only signal for direction or status.
- Hiding security information: always show safety status, permanent delegate, issuer and
  "not available to US persons" where relevant (from the skill: "no security indicators" is an
  anti-pattern for fintech).
- 3D or heavy animation inside the trading app.
- Client polling for live data: use the SSE streams.
- Emoji icons, inconsistent radii, more than two font families.

## 11. Pre-delivery checklist (per screen)

- [ ] Only monochrome surfaces; highlights only as signals
- [ ] Tabular numbers on every figure
- [ ] Focus states visible, keyboard order matches visual order
- [ ] `prefers-reduced-motion` respected
- [ ] Checked at 375, 768, 1024 and 1440px
- [ ] Skeletons for every async block
- [ ] CoinGecko attribution where onchain data is shown
- [ ] No hard-coded colors in components (tokens only)

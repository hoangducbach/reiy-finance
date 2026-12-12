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

1. **Cool neutrals first.** The interface is black and white pulled slightly toward steel blue:
   blue-black surfaces, cold chrome highlights (the Colossus reference). Saturated color appears
   only as a signal (price up or down, warning, error) or in content such as stock and token
   logos. If the chrome or surfaces look colorful, it is wrong.
2. **Quiet until it matters.** Large type, lots of space, few elements per view. One focal point
   per screen: the chrome headline on the landing, the price on a token card, the order button in
   the trade panel.
3. **Mystery through light, not decoration.** Depth comes from light: a spotlight, a soft radial
   glow, a metallic reflection. No drop-shadow stacks, no borders on everything, no illustrations
   outside the landing's line art (§7.2).
4. **Data is the hero in the app.** Outside the landing hero, numbers and charts carry the screen.
   Typography and alignment do the work; chrome effects stay on the landing hero and on the
   token coin at the trade moments (section 6).
5. **Accessible by default.** Contrast, focus, motion and touch rules below are requirements, not
   polish.

## 2. Color

### 2.1 Base palette (cool neutrals)

Neutrals with a slight steel-blue tint (OKLCH hue 250–262, chroma ≤ 0.016), so black reads as
deep blue-black and white as cold white. All values are for the dark theme; there is no light
theme in the MVP. Contrast ratios are computed from these values.

| Token                  | OKLCH (≈ hex)                 | Use                                                               |
| ---------------------- | ----------------------------- | ----------------------------------------------------------------- |
| `--background`         | `0.145 0.008 262` (`#080A0E`) | Page canvas                                                       |
| `--surface-1`          | `0.175 0.009 262` (`#0E1115`) | Cards, panels                                                     |
| `--surface-2`          | `0.2 0.01 262` (`#14161B`)    | Raised surfaces: popovers, dialogs, hovered rows                  |
| `--surface-3`          | `0.235 0.012 262` (`#1B1E24`) | Inputs, segmented controls, chips                                 |
| `--border`             | `0.27 0.012 262` (`#23272C`)  | Hairline dividers and card edges (1px)                            |
| `--border-strong`      | `0.37 0.014 260` (`#3B4047`)  | Focusable control outlines, active tabs                           |
| `--foreground`         | `0.97 0.004 250` (`#F3F5F8`)  | Primary text, headings, key numbers                               |
| `--muted-foreground`   | `0.7 0.016 255` (`#9EA5AF`)   | Secondary text, labels, axis ticks (6.7:1 on `--surface-3` or up) |
| `--primary`            | `0.97 0.004 250` (`#F3F5F8`)  | Primary button fill (dark text on white)                          |
| `--primary-foreground` | `0.145 0.008 262` (`#080A0E`) | Text on primary                                                   |
| `--glow`               | `0.82 0.035 250` (`#B4C6DB`)  | Steel-blue light: hero top glow, chrome tint, focus ring. No text |

In code the palette lives in `apps/web/src/app/globals.css` under shadcn's token names:
`--surface-1` is `--card`, `--surface-2` is `--popover` and `--muted`, `--surface-3` is
`--secondary` and `--accent`, and `--border-strong` is also `--input`. Use the Tailwind classes
(`bg-card`, `text-muted-foreground`, `border-border`, `text-positive`, ...), never raw hex.

Primary actions are cold-white buttons with blue-black text. Secondary actions are outlined with
`--border-strong` and white text. There is no brand hue.

**Scrollbars.** The page scrolls without a visible bar. Inner scroll areas (tables, sheets,
panels) show a 6 px thumb in foreground at 16% (30% on hover) on a transparent track
(`globals.css`, base layer).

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

Logos are the exception to the monochrome rule: stock and issuer logos (CoinGecko images) show in
full color because they are content, not decoration. They sit in a round avatar (`AssetLogo`),
never fill large areas, and never carry meaning on their own: the name or ticker is always in text
next to them. Without a logo the avatar shows the ticker's first two letters on `--secondary`.

### 2.3 Light effects

| Effect           | Recipe                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top glow         | `radial-gradient(...)` of `--glow` from above the top edge, brightest at the center (Colossus). Capped so header text keeps ≥ 4.5:1 (measured: ≥ 8:1); softer on phones |
| Card glow        | `radial-gradient(40% 60% at 0% 30%, color-mix(in oklab, var(--signal) 14%, transparent), transparent)` behind a price card, tinted by its direction                     |
| Chrome text (2D) | `background: linear-gradient(180deg, #FFFFFF 0%, #9A9A9A 45%, #2A2A2A 55%, #D9D9D9 100%); background-clip: text; color: transparent`                                    |
| Chrome text (3D) | React Three Fiber `Text3D` with a metallic `MeshStandardMaterial` (`metalness: 1`, `roughness: 0.15–0.3`) lit by a Lightformer studio `Environment`; see section 6      |
| Grain            | Optional 2–4% opacity noise overlay on hero backgrounds only                                                                                                            |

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
- Respect `prefers-reduced-motion`: disable the spotlight drift, hero particles, 3D float, idle
  turn, inertia and pointer tilt, parallax and tick flashes; keep instant state changes. A 3D
  object still turns when the user drags it or presses an arrow key, without easing.

## 6. 3D: interactive chrome

3D is used in two places: the landing hero (a chrome "REIY" wordmark) and the in-app token coin
(`TokenCoin`, a chrome coin with the ticker) for the trade confirmation and the "your shares
landed" success state. Both are React Three Fiber; code in `apps/web/src/components/three`.

- Stack: `three`, `@react-three/fiber`, `@react-three/drei` (`Text3D`, `Center`, `Environment`,
  `Lightformer`, `Float`). No postprocessing: Bloom cost a chunk and a pass for little gain.
- Look: polished chrome (`metalness: 1`, `roughness: 0.15–0.3`) on a transparent canvas over the
  black page. The studio light is an `Environment` built from `Lightformer` strips (long horizontal
  bands, two side bars), rendered once into a cube map, so the reflections read as white and grey
  bands like the Colossus reference. No HDR or preset file is fetched. The coin pairs a dark mirror
  face with satin letters (`roughness: 0.5`) so the ticker reads at every angle.
- Type: Geist SemiBold as a three.js typeface JSON (`apps/web/public/fonts`, printable ASCII,
  about 35 KB, SIL OFL 1.1 with `OFL.txt` next to it). One URL for every `Text3D`, so a page loads
  it once however many canvases it shows.
- Interaction: the hero tilts towards the pointer by at most ±8° and floats gently. Both objects
  turn when dragged, coast with inertia and settle on a readable face (the hero's front; either
  coin face). The coin sways slowly when idle and can spin once on mount (success state).
- Keyboard and screen readers: an interactive canvas sits in a focusable wrapper with
  `role="group"`, `aria-roledescription="3D model"`, an `aria-label` and a hidden hint. Arrow keys
  turn it (15° and 10° steps), Home resets it, and the focus ring is the standard 2px
  `--foreground` outline. The `<canvas>` itself is `aria-hidden`. A coin that only repeats nearby
  text can be `interactive={false}`: hidden from assistive tech, no tab stop.
- Performance: three and R3F never enter a page's first-load JS. A light client boundary loads the
  scene chunk with `React.lazy` only after hydration, when the box is within 200px of the viewport
  (IntersectionObserver), the main thread is idle and WebGL works. DPR is `[1, 2]` (`[1, 1.5]`
  under 640px). The frameloop runs only while the object is on screen, the tab is visible and
  motion is allowed; otherwise it is `demand` and renders only on drag or key input. Budget: the
  lazy 3D chunks stay under 300 KB gzipped (about 270 KB now, shared by the hero and every coin)
  and the font JSON under 150 KB.
- Logo: given a stock logo on a CORS-safe host (`coin-images.coingecko.com`), each coin face shows
  it as an unlit texture (`crossOrigin: anonymous`, true colors) in a thin chrome bezel, with the
  ticker smaller below. Any other host, or a texture that fails to load, keeps the ticker-only face.
- Fallback: the 2D chrome text (section 2.3) for the hero and a flat token-styled coin for
  `TokenCoin` render on the server and stay when WebGL is missing or the scene fails. The box is
  reserved by its size classes, and the fallback fades out only after the first 3D frame, so the
  swap shifts nothing. The real `<h1>` stays in the DOM.
- Reduced motion: no float, idle turn, inertia, spin on mount or pointer tilt; the scene renders a
  static frame and still turns on drag and keys.
- Limits: every canvas is its own WebGL context, and browsers keep about 16. Show a few coins at a
  time (one per dialog or success state), never one per list row. Keep everything else in the app
  2D.

### 6.1 Globe (Command Deck, Globe mode)

The third 3D place: tokenized stocks pinned at their headquarters on a dotted globe
(`components/three/globe-scene.tsx`, loaded by `GlobeStage` through the same `ThreeStage` gate).
It is a map, not chrome, so it is lit by shaders, not the studio environment.

- Look: a blue-black sphere (between `--background` and `--card`) with a faint `--glow` fresnel rim
  and key light, land as round dots in dimmed `--muted-foreground` fading towards the limb, a thin
  `--glow` atmosphere shell, pins in `--foreground` (brighter and haloed when the asset has a live
  command; `--warning` only for a safety alert), and 1px great-circle arcs from every pin to one
  "Solana" node. Steel and white only.
- Budget: six draw calls whatever the pin count (sphere, land points, arc segments, instanced
  pins, halo points, atmosphere); no textures, no post-processing, no drei; about 6,900 land dots
  from a 37 KB static file (25 KB gzipped). The scene chunk is 4.5 KB gzipped on top of the three
  and R3F chunks the hero and coin already share (about 250 KB gzipped); the globe view itself is
  about 9 KB. DPR `[1, 2]` (`[1, 1.5]` under 640px); the frameloop runs
  only on screen, in a visible tab, with motion allowed.
- Motion: a slow idle turn (one turn in about two minutes) that pauses while a pin is hovered and
  stops for good after the first drag, click or selection; damped inertia after a fling; an eased
  turn to a selected pin; a short light trail running along each arc. Under reduced motion: no idle
  turn, no inertia, no trail, and a selection jumps to the pin. No zoom, so the page keeps its
  scroll wheel; touch drags turn horizontally and let vertical swipes scroll.
- Layout: full screen from 1024px. The canvas fills the viewport under the header (diameter about
  0.87 of the shorter side; the camera zooms out on boxes taller than wide) and the page does not
  scroll. The rail with the feed status and "You" float at the left edge, the HEADQUARTERS list
  at the right edge (a "Headquarters" toggle chip between 1024 and 1279px), the PINS · LIVE chip
  bottom left and the footer strip (attribution) bottom right, all clear of the globe's middle.
  Phones and tablets: a full-width globe above the list; the dock as elsewhere.
- Glass: those panels, the chip and the card are `GlassPanel` (`features/deck`): Aceternity
  `LiquidGlass` with a deep rim (bevel 22px, displacement 64px, aberration 2px, frost 1.2px,
  tint 3.5%) so the globe bends through an 8px clear rim, and text on a 64% `--background` body
  inside it. Safari and Firefox get the frosted fallback, reduced transparency a solid `--card`.
- HUD: a liquid-glass card above the hovered or selected pin, centred, 16px clear of it, with a
  caret pointing down at the pin, so the pin and the pointer stay visible. It flips below when
  there is no room above, stays inside the viewport and slides off the glass panels while the
  caret can still reach the pin (`hud-placement.ts`). It follows the pin each frame with an
  exponential ease (rate 22/s) and snaps on a new pin or a flip. Entrance: fade, 6px rise and
  0.97 → 1 scale in 200ms ease-out; exit 120ms; reduced motion: opacity only, no movement.
  Only the card takes the pointer; a 250ms grace keeps it while the pointer moves onto it, and
  the idle turn pauses while it is open. Content: logo, name, tokens, price, premium vs the NYSE
  close (sign and arrow), safety (icon and words) and two actions; "Buy" is bright glass. On
  phones it docks above the bottom dock. Without WebGL the flat map (full screen too) anchors
  the card above its dot the same way.
- Accessibility: the canvas is `aria-hidden`; the globe box is a focusable `role="group"` with
  `aria-roledescription="3D globe"`, a visible focus ring and a hint shown on focus. Arrow keys
  cycle the pins west to east, Home and End jump to the ends, Enter opens the asset, Escape
  closes the card. A table of the same assets (city, price, premium or 24h change, safety) sits
  beside the globe as the screen-reader source of truth; picking a row selects its pin. Without
  WebGL the same dots draw as a flat SVG map with the pins.
- Contrast, measured from Chromium screenshots (worst background pixel behind the glyphs, text
  hidden) at 1800×860, 1440×900 and 390×844, refracting, frosted and reduced-transparency, card
  open: muted text on panels and card ≥ 5.8:1 (HUD 6.0, list 6.25, rail 6.9, footer 6.7,
  stats 7.3), "Wallet not configured" on its clear glass control 4.7:1, white ≥ 14.5:1, "Buy"
  13.1:1.

## 7. Components

Built with shadcn/ui (Radix primitives), styled only through the tokens above.

| Component      | Rules                                                                                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button         | Primary: white fill, black text. Secondary: outline. Ghost for toolbars. Min height 44px on touch. Show a spinner and disable while an async action runs                                                                          |
| Price card     | `--surface-1`, 16px radius, pair label in mono (`NVDAx/USDC`), name, price with muted decimals, change pill with arrow + sign, sparkline with a signal-tinted area fill and glow                                                  |
| Asset logo     | `AssetLogo` (shadcn `Avatar`): round stock logo, optional issuer logo badge in the bottom-right corner, ticker letters as fallback. `alt=""` (decorative) wherever the name is in adjacent text; fixed width/height, lazy loading |
| Badge          | Pill, 10–16% tinted background. Variants: issuer (neutral), `Gasless` (positive), `Paused` / `Multiplier window` (warning), `Loan participation` (warning), `Permanent delegate` (neutral with info icon)                         |
| Table/screener | Sticky header, tabular numbers, right-aligned numbers, row hover `--surface-2`, virtualized past 100 rows                                                                                                                         |
| Trade panel    | Buy/Sell segmented control, amount input with max button and quick amounts ($10–$100, §7.1), quote summary, safety status line, one primary button                                                                                |
| Toasts         | `sonner` with semantic variants (`toast.success`, `toast.error`); include the transaction signature link on success                                                                                                               |
| Dialogs/sheets | Wallet connect, order review. Focus trapped, Escape closes                                                                                                                                                                        |
| Attribution    | Once, in the site footer on every page: GeckoTerminal and "Powered by CoinGecko API". Not repeated next to data blocks                                                                                                            |

Icons: Lucide only (installed by shadcn). No emoji as icons.

### 7.1 Trading surfaces

The asset sheet and the trade dialog are lit, not flat: the pure dark `--background` (blue-black,
never the grey `--popover`) with shaped light on it, like a product shot. The landing hero keeps its
top glow; its lower sections follow §7.2. Code: `TradeBackdrop` (`components/trade-backdrop.tsx`), `GlassControl`
and `FROSTED_PANEL` (`components/glass.tsx`), the coin light in `TokenCoinSlot`.

Backdrop recipe (all layers `aria-hidden`, no pointer events, at `-z-10` in an isolated surface):

| Layer         | Shape                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Key light     | Off-axis radial ellipse `85% 55% at 0% 0%`, `--glow` 18% fading to 5% then clear               |
| Sweep         | `conic-gradient` from the top-right corner: two thin beams of `--glow` (9%, 6%), masked out    |
| Counter light | Radial ellipse `70% 40% at 100% 100%`, `--glow` 10%                                            |
| Horizon arc   | The rim of an ellipse wider than the surface, low down: a 4% band of `--foreground` at 7%      |
| Light rays    | Magic UI `LightRays` (5 rays, 50% opacity, `--glow` 28%); dialog only, off with reduced motion |
| Coin pool     | `closest-side` ellipse behind the coin: `--foreground` 14% into `--glow` 7%                    |
| Success glint | A lit floor ellipse under the coin and a four-point specular star that fades in once           |

Steel and cold white only; logos stay the only full color. Everything is static except the rays
and the glint's one fade (opacity and scale), both skipped under `prefers-reduced-motion`.

Liquid glass (Aceternity `LiquidGlass` through `GlassControl`) is for controls only, at most a few
per view: the amount step's quick amounts ($10 / $20 / $50 / $100, one segmented pill), the order
step's primary action ("Confirm and sign", bright glass with dark text; the same glass holds "Get a
new quote" and the busy states so it never jumps) and the "0 SOL Gasless" pill. Cards are frosted,
not liquid: `FROSTED_PANEL` (55% `--card`, `backdrop-blur-xl`, a 10% `--foreground` hairline on
top). Token rows keep the 3D tilt and use the unblurred `TRANSLUCENT_PANEL`, because
`backdrop-filter` would flatten their 3D layers; Aceternity's glare card is not used (fixed size,
rainbow foil).

Glass modes: Chromium refracts through an SVG `backdrop-filter`; Safari and Firefox get frosted
glass (`blur(20px)`) on a token fill; `prefers-reduced-transparency` gets a solid token fill
(`--secondary`, or `--primary` for the bright action). The glass draws the 2px focus outline around
the control inside, or each quick amount draws an inset one. Every glass control is ≥ 44px tall.

Contrast, measured from Chromium screenshots (worst background pixel behind the glyphs, text
hidden) at 1440 and 390px, refracting, frosted and reduced-transparency:

| Text                                       | Worst ratio |
| ------------------------------------------ | ----------- |
| Muted labels, hints, notes on the backdrop | 5.0:1       |
| Muted text in frosted cards (by the coin)  | 6.5:1       |
| Quick amount, muted, on glass              | 5.2:1       |
| Quick amount, pressed, white on glass      | 9.5:1       |
| "0 SOL Gasless", positive on glass         | 8.0:1       |
| "Confirm and sign", dark on bright glass   | 12.8:1      |

### 7.2 Landing

The landing (`/`, `components/landing`) runs top to bottom: the chrome hero with a flip-words line
and two liquid-glass CTAs, a logo cloud, the live Command Feed (users act from here; "Open the
full deck" goes to `/app`), Why Reiy (bento), the safety decode, how it works and a final CTA.
It extends §1 and §7.1 for this page only:

- **Line art.** Feature tiles and steps carry geometric line drawings (the one place illustrations
  are allowed): 1.25–1.5px strokes in `currentColor` at 20/50/85% opacity, one `--glow` accent
  each, drawn once on view with Motion `pathLength`, static under reduced motion, `aria-hidden`.
- **Glass.** CTAs and the logo pause button are liquid glass (`GlassControl`); the closing CTA
  panel is one large `LiquidGlass` (the only liquid-glass panel); tiles, steps and the decode panel
  are `FROSTED_PANEL`; marquee pills are `TRANSLUCENT_PANEL` (many move, so no blur).
- **Light.** Section light is steel only: radial and conic `--glow` at ≤ 22%, edges masked so no
  band shows where a section ends.
- **Logos.** The logo cloud is the only full-color block: stock and issuer logos from the BFF and
  the Solana mark (`simple-icons`). One accessible list; the marquee copy is `aria-hidden` and
  inert; a pause toggle; a static wrapped grid under reduced motion; Solana and issuer pills only
  when stocks fail to load.
- **Text motion.** Section headings write in once (`TextGenerateEffect`), the decode rows
  unscramble once in sequence (`EncryptedText`). Real text is always in the DOM for assistive
  tech (an `sr-only` heading or value); the animated glyphs are `aria-hidden`. Reduced motion
  shows final text at once. Springs or 200–600 ms ease-out, `whileInView` once.
- **Contrast** (worst glyph-background pixel, Chromium screenshots at 1440 and 390px, refracting,
  frosted and reduced-transparency): muted text on the refracting final CTA glass 5.1:1, muted
  text elsewhere ≥ 5.9:1, white text ≥ 12.4:1, dark text on the bright CTA 13.1:1, decode
  `--positive` 10.9:1.

### 7.3 Command Deck

The app screen (`/app`, code in `apps/web/src/features/deck`): not a card grid. A left rail of
mono caps labels with boxed counts (COMMANDS, WATCHLIST, HOLDINGS, ALERTS), one stage in the
middle, a quiet "You" column on the right; the §7.1 backdrop, fixed behind the page, static.

- **Stage.** The selected command is the focal point: severity (icon and word), a large light
  title (`font-light`, up to 2.75rem), ONE plain-language sentence that says why, a glowing line
  chart, four key numbers in a `<dl>` with mono micro-labels (PRICE · VS CLOSE · LIQUIDITY ·
  SAFETY; jargon labels have a tooltip), one primary action in bright liquid glass and "Why?" as an
  outline button. Everything else waits behind a "Details" disclosure.
- **Chart.** Monochrome: a 2px `--foreground` line, the same path blurred in `--glow` for the
  glow, a `--glow` fill fading to clear, the NYSE close as a dashed `--muted-foreground` line with
  its label, and a lit dot on the live price. No axes; direction and size are in the numbers next
  to it. One `role="img"` with the values in its name.
- **Queue.** The other commands as rows, not cards: logo, title, a 2px severity tick with icon and
  word, one number. Hairline dividers, `--foreground` 5% on hover.
- **Markets.** Pill filters in one liquid-glass group (pressed pill is cold white), a heat strip
  of tiles tinted `--positive` / `--negative` at 8, 14 or 20% by the size of the gap with the
  signed number and arrow written in every tile, then a clean table (sticky header, tabular
  right-aligned numbers, stacked stock logo with issuer badge).
- **Glass.** Liquid glass on controls: the mode switch (Commands · Markets · Globe, the
  selected tab a cold-white pill that slides), the market filters, the stage's primary action, the
  connect button and, on phones, the bottom dock. The dock puts a 70% `--background` body inside
  the glass because page content scrolls under it. Globe mode is the exception: it is full
  screen and its rail, "You", list, chips, footer and card are liquid-glass panels over the
  globe (§6.1).
- **Phones.** The rail becomes the dock (four 56px targets, safe-area padding) and "You" a bottom
  sheet. The mode switch moves under the header.
- **Motion.** Springs (stiffness 380, damping 34; about 300 ms): the stage cross-fades with a 16px
  rise, the logo travels between the queue row and the stage, rows move with `layout`. Nothing
  moves under reduced motion.

Contrast, measured from Chromium screenshots at 1440 and 390px (worst background pixel behind
the glyphs, text hidden), refracting, frosted and reduced-transparency:

| Text                                         | Worst ratio |
| -------------------------------------------- | ----------- |
| Rail labels and boxed counts on the backdrop | 6.5:1       |
| Stage micro-labels (PRICE, VS CLOSE, …)      | 5.2:1       |
| Why sentence, YOU prompt (muted)             | 6.7:1       |
| Severity word (positive) on the backdrop     | 10.3:1      |
| Mode tabs, unselected, on glass              | 9.5:1       |
| Mode tab, selected (dark on cold-white pill) | 15.1:1      |
| Dock labels on glass                         | 9.1:1       |
| "Buy $20", dark on bright glass              | 13.0:1      |
| Heat tile number (negative on its tint)      | 5.8:1       |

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
- Brand-colored buttons, colored gradients across large areas (the steel light of §7.1 is
  the one exception), neon everywhere.
- Color as the only signal for direction or status.
- Hiding security information: always show safety status, permanent delegate, issuer and
  "not available to US persons" where relevant (from the skill: "no security indicators" is an
  anti-pattern for fintech).
- 3D outside the hero and the token coin, or 3D in lists, tables and charts.
- Client polling for live data: use the SSE streams.
- Emoji icons, inconsistent radii, more than two font families.

## 11. Pre-delivery checklist (per screen)

- [ ] Only monochrome surfaces; highlights only as signals; logos are the only full-color content
- [ ] Tabular numbers on every figure
- [ ] Focus states visible, keyboard order matches visual order
- [ ] `prefers-reduced-motion` respected
- [ ] Checked at 375, 768, 1024 and 1440px
- [ ] Skeletons for every async block
- [ ] CoinGecko attribution where onchain data is shown
- [ ] No hard-coded colors in components (tokens only)

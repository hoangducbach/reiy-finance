'use client';

import type { Command } from '@reiy/core';
import { List, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { GlobeFrame, GlobePin, ScreenPoint } from '@/components/three/globe-scene';
import { GlobeStage } from '@/components/three/globe-stage';
import { REDUCED_MOTION_QUERY, SMALL_SCREEN_QUERY } from '@/components/three/use-three-gate';
import { useCommandFeed } from '@/features/commands/hooks';
import { GlassPanel } from '@/features/deck/components/glass-panel';
import { useWatchlist } from '@/features/deck/hooks';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatPct, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { GlobeAssetList } from './components/globe-asset-list';
import { GlobeFlatMap } from './components/globe-flat-map';
import { GlobeHud } from './components/globe-hud';
import { buildGlobeAssets, type GlobeAsset } from './globe-data';
import { useGlobeDots, useGlobeScreener, useHudDetails } from './hooks';
import { followStep, placeHudCard, type HudSide, type Rect } from './hud-placement';
import { cyclePin } from './keyboard';
import { globeSafetyStatus } from './safety';

/**
 * Globe mode of the Command Deck (`/app?view=globe`): tokenized stocks pinned at their company
 * headquarters on a dotted 3D globe, with an equivalent accessible list. Safe to load with
 * `next/dynamic({ ssr: false })`; three/R3F load later still, through `GlobeStage`.
 */
export interface GlobeViewProps {
  /** Opens the trade or asset sheet for a CoinGecko RWA asset id. */
  onSelectAsset?: (assetId: string) => void;
  /** The HUD's "Buy" action; defaults to `onSelectAsset`. */
  onBuyAsset?: (assetId: string) => void;
  /**
   * Commands the deck already streams. Pass them to share its `/api/stream/commands` connection;
   * without them the globe opens its own (shared feed).
   */
  commands?: readonly Command[];
  /** Time of the last event on that feed; refreshes the watchlist (vs close for every pin). */
  lastFeedEventAt?: number | null;
  className?: string;
}

export function GlobeView(props: GlobeViewProps) {
  return props.commands ? (
    <GlobeExperience {...props} commands={props.commands} />
  ) : (
    <GlobeWithOwnFeed {...props} />
  );
}

function GlobeWithOwnFeed(props: GlobeViewProps) {
  const feed = useCommandFeed(null);
  return <GlobeExperience {...props} commands={feed.commands} lastFeedEventAt={feed.lastEventAt} />;
}

/** How long a card stays after the pointer leaves its pin, so the pointer can reach it. */
const HOVER_GRACE_MS = 250;
/** How tightly the card follows its pin while the globe turns, per second. */
const HUD_FOLLOW_RATE = 22;
/** Marks the glass panels that float over the globe; the card keeps clear of them. */
export const GLOBE_PANEL_ATTR = 'data-globe-panel';
const LIST_ID = 'globe-asset-list';

/** The card's entrance: a gentle fade, a short rise and a slight scale; the exit is quicker. */
const HUD_MOTION = {
  initial: { opacity: 0, y: 6, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: 4, scale: 0.98, transition: { duration: 0.12, ease: 'easeIn' } },
} as const;
/** Reduced motion: no movement, only the opacity changes. */
const HUD_FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
} as const;

function GlobeExperience({
  onSelectAsset,
  onBuyAsset,
  commands,
  lastFeedEventAt,
  className,
}: GlobeViewProps & { commands: readonly Command[] }) {
  const screener = useGlobeScreener();
  const watchlist = useWatchlist(lastFeedEventAt ?? null);
  const dots = useGlobeDots(true);
  const assets = useMemo(
    () => buildGlobeAssets(screener.data, commands, undefined, watchlist.data?.assets),
    [screener.data, commands, watchlist.data],
  );
  const pinned = useMemo(() => assets.filter((asset) => asset.location !== null), [assets]);
  const pins = useStablePins(pinned);
  const liveCount = assets.filter((asset) => asset.hasCommand).length;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const activeId = hoveredId ?? selectedId;
  const activeAsset = assets.find((asset) => asset.id === activeId) ?? null;
  const details = useHudDetails(activeAsset?.id ?? null, activeAsset?.tokens[0]?.mint ?? null);

  const smallScreen = useMediaQuery(SMALL_SCREEN_QUERY);
  const reduceMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const [sceneLive, setSceneLive] = useState(false);

  const hintId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const solanaRef = useRef<HTMLSpanElement>(null);
  const hoverTimer = useRef<number | null>(null);
  const nonce = useRef(0);

  const cancelHoverTimer = () => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  useEffect(() => cancelHoverTimer, []);

  const select = useCallback(
    (assetId: string | null) => {
      setSelectedId(assetId);
      setHoveredId(null);
      const asset = assets.find((item) => item.id === assetId);
      if (asset?.location) {
        nonce.current += 1;
        setFocus({ id: asset.id, nonce: nonce.current });
      }
      setAnnouncement(asset ? describeForScreenReader(asset) : '');
    },
    [assets],
  );

  const onHover = useCallback((assetId: string | null) => {
    cancelHoverTimer();
    if (assetId !== null) {
      setHoveredId(assetId);
      return;
    }
    hoverTimer.current = window.setTimeout(() => setHoveredId(null), HOVER_GRACE_MS);
  }, []);

  const follow = useHudFollow({ boxRef, hudRef, activeId, reduceMotion });

  const sceneLiveRef = useRef(false);
  const onFrame = useCallback(
    (frame: GlobeFrame) => {
      if (!sceneLiveRef.current) {
        sceneLiveRef.current = true;
        setSceneLive(true);
      }
      follow.onFrame(frame.active);
      placeLabel(solanaRef.current, frame.solana);
    },
    [follow],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys pressed on the card's buttons belong to those buttons.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' && activeAsset) {
      event.preventDefault();
      onSelectAsset?.(activeAsset.id);
      return;
    }
    if (event.key === 'Escape' && activeId) {
      event.preventDefault();
      select(null);
      return;
    }
    const current = pinned.findIndex((asset) => asset.id === selectedId);
    const next = cyclePin(event.key, current >= 0 ? current : null, pinned.length);
    const target = next === null ? undefined : pinned[next];
    if (!target) return;
    event.preventDefault();
    select(target.id);
  };

  const hud = activeAsset ? (
    <GlobeHud
      asset={activeAsset}
      details={details}
      pricesLoading={screener.isPending}
      onBuy={() => (onBuyAsset ?? onSelectAsset)?.(activeAsset.id)}
      onDetails={() => onSelectAsset?.(activeAsset.id)}
      onClose={activeAsset.id === selectedId ? () => select(null) : undefined}
      onPointerEnter={cancelHoverTimer}
      onPointerLeave={() => onHover(null)}
    />
  ) : null;

  // The card's content (skeletons, then details) can change its height: place it again.
  useEffect(() => follow.kick(), [follow, hud]);

  return (
    <section aria-label="Globe" className={cn('flex flex-col gap-4', className)}>
      {/* Phones and tablets: a full-width globe above the list. From 1024px: the globe fills the
          viewport under the header and the panels float over it (design-system.md §6.1). */}
      <div
        ref={boxRef}
        tabIndex={0}
        role="group"
        aria-roledescription="3D globe"
        aria-label="Stocks pinned at their headquarters"
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
        data-testid="globe-box"
        className="group/globe relative isolate -mx-5 h-[min(100vw,36rem)] overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring md:-mx-8 lg:fixed lg:inset-x-0 lg:top-16 lg:bottom-0 lg:z-0 lg:mx-0 lg:h-auto"
      >
        {/* Steel light pooled behind the globe (design-system.md §2.3). */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--glow)_9%,transparent),transparent_75%)]"
        />
        <GlobeStage
          className="absolute inset-0"
          fallback={
            <GlobeFlatMap
              dots={dots.data}
              assets={assets}
              activeId={activeId}
              onPick={select}
              // Full screen too, kept clear of the side panels.
              className="px-4 lg:pr-28 lg:pl-72 xl:pr-[25rem] xl:pl-72"
            />
          }
          dots={dots.data}
          pins={pins}
          activeId={activeId}
          focus={focus}
          onHover={onHover}
          onPick={select}
          onFrame={onFrame}
        />

        <GlassPanel
          {...{ [GLOBE_PANEL_ATTR]: '' }}
          radius={18}
          className="pointer-events-none absolute top-3 left-5 md:left-8 lg:top-auto lg:bottom-4 lg:left-5"
          bodyClassName="px-3.5 py-2"
        >
          <dl className="flex gap-4 font-mono text-[0.6875rem] tracking-[0.16em] text-muted-foreground uppercase">
            <div className="flex items-baseline gap-2">
              <dt>Pins</dt>
              <dd className="text-base tracking-normal text-foreground tabular-nums">
                {pinned.length}
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt>Live</dt>
              <dd className="text-base tracking-normal text-foreground tabular-nums">
                {liveCount}
              </dd>
            </div>
          </dl>
        </GlassPanel>

        <span
          ref={solanaRef}
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-0 left-0 font-mono text-[0.625rem] tracking-[0.2em] text-muted-foreground uppercase opacity-0',
            !sceneLive && 'hidden',
          )}
        >
          Solana
        </span>

        {!smallScreen ? (
          // Positioned every frame by `useHudFollow`; only the card itself takes the pointer.
          <div
            ref={hudRef}
            data-testid="globe-hud-anchor"
            data-side="above"
            className="group/hud pointer-events-none absolute top-0 left-0 z-10 opacity-0 transition-opacity duration-150 ease-out motion-reduce:transition-none"
            style={{ '--hud-caret': '140px' } as CSSProperties}
          >
            <AnimatePresence>
              {hud ? (
                <motion.div
                  key="hud"
                  data-hud-card=""
                  {...(reduceMotion ? HUD_FADE : HUD_MOTION)}
                  className="relative [transform-origin:var(--hud-caret)_100%] group-data-[side=below]/hud:[transform-origin:var(--hud-caret)_0%]"
                >
                  <div className="pointer-events-auto">{hud}</div>
                  <HudCaret />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        ) : null}

        <p
          id={hintId}
          className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full lg:top-4 lg:bottom-auto border border-foreground/10 bg-background/85 px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground opacity-0 transition-opacity duration-200 group-focus-visible/globe:opacity-100 motion-reduce:transition-none"
        >
          Arrow keys move between pins. Enter opens. Esc closes.
        </p>
      </div>

      {smallScreen && hud ? (
        // Phones: the card docks at the bottom of the viewport, where a tap on a row can see it,
        // above the deck's dock so the sections stay reachable.
        <div className="fixed inset-x-0 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3">
          {hud}
        </div>
      ) : null}

      {/* Narrow desktops: the list folds into a chip so the globe keeps the middle. */}
      <GlassPanel
        {...{ [GLOBE_PANEL_ATTR]: '' }}
        radius={999}
        className="fixed top-20 right-5 z-20 hidden lg:max-xl:flex"
        bodyClassName="bg-background/80"
      >
        <button
          type="button"
          aria-expanded={listOpen}
          aria-controls={LIST_ID}
          onClick={() => setListOpen((open) => !open)}
          className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 font-mono text-xs tracking-[0.16em] text-foreground uppercase focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {listOpen ? (
            <X aria-hidden="true" className="size-4" />
          ) : (
            <List aria-hidden="true" className="size-4" />
          )}
          Headquarters
          <span className="text-muted-foreground tabular-nums">{assets.length}</span>
        </button>
      </GlassPanel>

      <aside
        id={LIST_ID}
        aria-label="Stocks on the globe"
        {...{ [GLOBE_PANEL_ATTR]: '' }}
        className={cn(
          'flex max-h-[34rem] min-h-0 flex-col lg:fixed lg:right-5 lg:bottom-16 lg:z-20 lg:max-h-none lg:w-80 xl:top-20 xl:flex xl:w-[23rem] 2xl:w-96',
          listOpen ? 'lg:top-36' : 'lg:max-xl:hidden',
        )}
      >
        <GlassPanel className="min-h-0 flex-1">
          <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
            <h2 className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
              [ Headquarters ]
            </h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {assets.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-2">
            <GlobeAssetList
              assets={assets}
              selectedId={selectedId}
              pricesLoading={screener.isPending}
              onSelect={select}
            />
          </div>
          <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
            The safety guard checks every token live before each trade.
          </p>
          {screener.isError ? (
            <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
              Prices are unavailable right now.
            </p>
          ) : null}
        </GlassPanel>
      </aside>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}

/** Points from the card's edge at its pin: down when the card is above, up when below. */
function HudCaret() {
  return (
    <svg
      aria-hidden
      width="16"
      height="8"
      viewBox="0 0 16 8"
      className="pointer-events-none absolute left-[calc(var(--hud-caret)-8px)] group-data-[side=above]/hud:top-full group-data-[side=below]/hud:bottom-full group-data-[side=below]/hud:rotate-180"
    >
      <path
        d="M0 0 L8 8 L16 0"
        className="fill-background/90 stroke-foreground/55"
        strokeWidth={1}
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface HudFollowOptions {
  boxRef: RefObject<HTMLDivElement | null>;
  hudRef: RefObject<HTMLDivElement | null>;
  activeId: string | null;
  reduceMotion: boolean;
}

/**
 * Keeps the HUD card above its pin while the globe turns: the scene reports the pin each frame,
 * the card eases towards its place (`followStep`), and a requestAnimationFrame loop finishes the
 * ease once the globe stops drawing. A new pin, a flip above or below, or reduced motion snap
 * instead of sliding. Writes `transform` only, so it never re-renders React.
 */
function useHudFollow({ boxRef, hudRef, activeId, reduceMotion }: HudFollowOptions) {
  const live = useRef({ activeId, reduceMotion });
  live.current = { activeId, reduceMotion };
  const anchor = useRef<ScreenPoint | null>(null);
  const placed = useRef<{ id: string; x: number; y: number; side: HudSide; t: number } | null>(
    null,
  );
  const frame = useRef<number | null>(null);

  const [api] = useState(() => {
    const tick = () => {
      frame.current = null;
      const box = boxRef.current;
      const wrapper = hudRef.current;
      const card = wrapper?.querySelector<HTMLElement>('[data-hud-card]');
      const id = live.current.activeId;
      if (!box || !wrapper || !card) return;
      // Until the 3D scene reports its first frame (and for good without WebGL), the flat map's
      // dot is the pin.
      const point = anchor.current ?? flatMapPin(box, id);
      if (!point || !point.visible) {
        wrapper.style.opacity = '0';
        wrapper.style.visibility = 'hidden';
        return;
      }
      const target = placeHudCard({
        anchor: point,
        card: { width: card.offsetWidth, height: card.offsetHeight },
        bounds: { width: box.clientWidth, height: box.clientHeight },
        avoid: panelRects(box),
      });
      const now = performance.now();
      const previous = placed.current;
      const slide =
        !live.current.reduceMotion &&
        previous !== null &&
        previous.id === id &&
        previous.side === target.side;
      const dt = previous ? Math.min(0.05, Math.max(1 / 240, (now - previous.t) / 1000)) : 0;
      let x = slide ? followStep(previous.x, target.x, dt, HUD_FOLLOW_RATE) : target.x;
      let y = slide ? followStep(previous.y, target.y, dt, HUD_FOLLOW_RATE) : target.y;
      const settled = Math.abs(x - target.x) < 0.3 && Math.abs(y - target.y) < 0.3;
      if (settled) {
        // Whole pixels at rest, so the text is sharp.
        x = Math.round(target.x);
        y = Math.round(target.y);
      }
      wrapper.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      wrapper.style.setProperty('--hud-caret', `${Math.round(target.caretX)}px`);
      wrapper.dataset.side = target.side;
      wrapper.style.opacity = '1';
      wrapper.style.visibility = 'visible';
      placed.current = id ? { id, x, y, side: target.side, t: now } : previous;
      if (!settled) frame.current = requestAnimationFrame(tick);
    };
    const run = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      tick();
    };
    return {
      /** The scene's report for this frame: placed in the same frame, so the card never lags. */
      onFrame(point: ScreenPoint | null) {
        // Keep the last point while the card fades out.
        if (point) anchor.current = point;
        if (live.current.activeId) run();
      },
      kick() {
        if (frame.current === null) frame.current = requestAnimationFrame(tick);
      },
    };
  });

  // Box or card size changes (resize, content loading) move the card's place.
  useEffect(() => {
    const box = boxRef.current;
    const wrapper = hudRef.current;
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => api.kick());
    if (box) observer.observe(box);
    if (wrapper) observer.observe(wrapper);
    return () => observer.disconnect();
  }, [api, boxRef, hudRef]);

  useEffect(() => {
    // A new pin starts from its own place, not from the last one.
    if (activeId === null) placed.current = null;
    api.kick();
  }, [api, activeId]);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  return api;
}

/** The glass panels over the globe, in the box's coordinates. */
function panelRects(box: HTMLElement): Rect[] {
  const origin = box.getBoundingClientRect();
  const rects: Rect[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(`[${GLOBE_PANEL_ATTR}]`)) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    rects.push({
      x: rect.left - origin.left,
      y: rect.top - origin.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return rects;
}

function flatMapPin(box: HTMLElement, id: string | null): ScreenPoint | null {
  if (!id) return null;
  const dot = [...box.querySelectorAll<SVGElement>('[data-pin]')].find(
    (element) => element.dataset.pin === id,
  );
  if (!dot) return null;
  const origin = box.getBoundingClientRect();
  const rect = dot.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - origin.left,
    y: rect.top + rect.height / 2 - origin.top,
    visible: true,
  };
}

/** Rebuilds the pin list only when an id, place or tone changes, not on every price tick. */
function useStablePins(pinned: readonly GlobeAsset[]): GlobePin[] {
  const pins = pinned.map((asset) => ({
    id: asset.id,
    lat: asset.location?.lat ?? 0,
    lng: asset.location?.lng ?? 0,
    tone:
      asset.safety === 'alert'
        ? ('alert' as const)
        : asset.hasCommand
          ? ('hot' as const)
          : ('base' as const),
  }));
  const key = pins.map((pin) => `${pin.id}:${pin.tone}`).join('|');
  const stable = useRef<{ key: string; pins: GlobePin[] }>({ key, pins });
  if (stable.current.key !== key) stable.current = { key, pins };
  return stable.current.pins;
}

function placeLabel(element: HTMLElement | null, point: ScreenPoint) {
  if (!element) return;
  element.style.transform = `translate3d(${Math.round(point.x + 10)}px, ${Math.round(point.y - 6)}px, 0)`;
  element.style.opacity = point.visible ? '1' : '0';
}

function describeForScreenReader(asset: GlobeAsset): string {
  const parts = [asset.name];
  if (asset.location) parts.push(asset.location.city);
  if (asset.priceUsd !== null) parts.push(formatUsd(asset.priceUsd));
  if (asset.premiumPct !== null) parts.push(`${formatPct(asset.premiumPct)} vs close`);
  parts.push(globeSafetyStatus(asset.safety).text);
  return parts.join(', ');
}

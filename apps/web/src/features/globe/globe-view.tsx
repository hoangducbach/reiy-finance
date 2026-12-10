'use client';

import type { Command } from '@reiy/core';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { GlobeFrame, GlobePin, ScreenPoint } from '@/components/three/globe-scene';
import { GlobeStage } from '@/components/three/globe-stage';
import { SMALL_SCREEN_QUERY } from '@/components/three/use-three-gate';
import { FROSTED_PANEL } from '@/components/glass';
import { useCommandFeed } from '@/features/commands/hooks';
import { useWatchlist } from '@/features/deck/hooks';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatPct, formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { GlobeAssetList } from './components/globe-asset-list';
import { GlobeFlatMap } from './components/globe-flat-map';
import { GlobeHud } from './components/globe-hud';
import { buildGlobeAssets, type GlobeAsset } from './globe-data';
import { useGlobeDots, useGlobeScreener, useHudDetails } from './hooks';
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
const HUD_GAP = 22;
const EDGE = 8;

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
  const activeId = hoveredId ?? selectedId;
  const activeAsset = assets.find((asset) => asset.id === activeId) ?? null;
  const details = useHudDetails(activeAsset?.id ?? null, activeAsset?.tokens[0]?.mint ?? null);

  const smallScreen = useMediaQuery(SMALL_SCREEN_QUERY);
  const [sceneLive, setSceneLive] = useState(false);
  const floating = sceneLive && !smallScreen;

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

  const sceneLiveRef = useRef(false);
  const onFrame = useCallback((frame: GlobeFrame) => {
    if (!sceneLiveRef.current) {
      sceneLiveRef.current = true;
      setSceneLive(true);
    }
    const box = boxRef.current;
    if (!box) return;
    placeHud(hudRef.current, frame.active, box);
    placeLabel(solanaRef.current, frame.solana);
  }, []);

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

  return (
    <section
      aria-label="Globe"
      className={cn('grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start', className)}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div
          ref={boxRef}
          tabIndex={0}
          role="group"
          aria-roledescription="3D globe"
          aria-label="Stocks pinned at their headquarters"
          aria-describedby={hintId}
          onKeyDown={onKeyDown}
          className="group/globe relative isolate h-[22rem] overflow-hidden rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-[30rem] lg:h-[min(74vh,46rem)]"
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
                className="px-4"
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

          <dl className="pointer-events-none absolute top-4 left-4 flex gap-5 font-mono text-[0.6875rem] tracking-[0.16em] text-muted-foreground uppercase">
            <div className="flex flex-col gap-1">
              <dt>Pins</dt>
              <dd className="text-lg tracking-normal text-foreground tabular-nums">
                {pinned.length}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt>Live</dt>
              <dd className="text-lg tracking-normal text-foreground tabular-nums">{liveCount}</dd>
            </div>
          </dl>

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

          {floating && hud ? (
            <div ref={hudRef} className="absolute top-0 left-0 z-10 opacity-0">
              {hud}
            </div>
          ) : null}
          {!floating && !smallScreen && hud ? (
            <div className="absolute top-4 right-4 z-10">{hud}</div>
          ) : null}

          <p
            id={hintId}
            className={cn(
              'pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground opacity-0 transition-opacity duration-200 group-focus-visible/globe:opacity-100 motion-reduce:transition-none',
              FROSTED_PANEL,
            )}
          >
            Arrow keys move between pins. Enter opens. Esc closes.
          </p>
        </div>

        {smallScreen && hud ? (
          // Phones: the card docks at the bottom of the viewport, where a tap on a row can see it.
          <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {hud}
          </div>
        ) : null}
      </div>

      <aside
        aria-label="Stocks on the globe"
        className={cn(
          'flex max-h-[min(74vh,46rem)] min-h-0 flex-col overflow-hidden rounded-3xl',
          FROSTED_PANEL,
        )}
      >
        <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
          <h2 className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
            [ Headquarters ]
          </h2>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {assets.length}
          </span>
        </div>
        <div className="min-h-0 overflow-y-auto pb-2">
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
      </aside>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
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

/** Puts the card beside its pin, flipped to the left near the right edge, kept inside the box. */
function placeHud(element: HTMLElement | null, point: ScreenPoint | null, box: HTMLElement) {
  if (!element) return;
  if (!point || !point.visible) {
    element.style.opacity = '0';
    element.style.pointerEvents = 'none';
    return;
  }
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const maxX = box.clientWidth - width - EDGE;
  const maxY = box.clientHeight - height - EDGE;
  let x = point.x + HUD_GAP;
  if (x > maxX) x = point.x - HUD_GAP - width;
  x = Math.max(EDGE, Math.min(maxX, x));
  const y = Math.max(EDGE, Math.min(maxY, point.y - height / 2));
  element.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  element.style.opacity = '1';
  element.style.pointerEvents = 'auto';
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

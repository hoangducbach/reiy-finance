'use client';

import { BellRing, Briefcase, ListOrdered, Table2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { GlassControl } from '@/components/glass';
import { cn } from '@/lib/utils';

export type RailItem = 'commands' | 'watchlist' | 'holdings' | 'alerts';

export const RAIL_ITEMS: readonly RailItem[] = ['commands', 'watchlist', 'holdings', 'alerts'];

const LABELS: Record<RailItem, string> = {
  commands: 'Commands',
  watchlist: 'Watchlist',
  holdings: 'Holdings',
  alerts: 'Alerts',
};

const ICONS: Record<RailItem, LucideIcon> = {
  commands: ListOrdered,
  watchlist: Table2,
  holdings: Briefcase,
  alerts: BellRing,
};

export interface RailProps {
  /** `null` while unknown (still loading, or no wallet for holdings): shows a dash. */
  counts: Record<RailItem, number | null>;
  active: RailItem | null;
  onSelect: (item: RailItem) => void;
}

function countText(count: number | null): string {
  return count === null ? '–' : String(count);
}

function accessibleName(item: RailItem, count: number | null): string {
  return count === null ? LABELS[item] : `${LABELS[item]}, ${count}`;
}

/** The boxed count beside a rail label (LangSmith-style): mono, tabular, hairline box. */
function CountBox({ count, active }: { count: number | null; active: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-5 min-w-6 items-center justify-center rounded-[5px] border px-1.5 font-mono text-[11px] tabular-nums',
        active
          ? 'border-foreground/40 text-foreground'
          : 'border-border-strong text-muted-foreground',
      )}
    >
      {countText(count)}
    </span>
  );
}

/**
 * Desktop left rail: mono caps labels with boxed counts, lots of air. Each entry filters or
 * scrolls the stage; the active one carries `aria-current` and a short light bar.
 */
export function DeckRail({
  counts,
  active,
  onSelect,
  children,
}: RailProps & { children?: ReactNode }) {
  return (
    <nav aria-label="Deck sections" className="flex h-full flex-col gap-10">
      <ul className="flex flex-col gap-1">
        {RAIL_ITEMS.map((item) => {
          const selected = item === active;
          return (
            <li key={item}>
              <button
                type="button"
                aria-current={selected ? 'true' : undefined}
                aria-label={accessibleName(item, counts[item])}
                onClick={() => onSelect(item)}
                className={cn(
                  'group relative flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg pr-2 pl-4 text-left font-mono text-xs tracking-[0.16em] uppercase transition-colors duration-200',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full transition-opacity duration-200',
                    selected
                      ? 'bg-foreground opacity-100 shadow-[0_0_10px_var(--glow)]'
                      : 'opacity-0',
                  )}
                />
                <span>{LABELS[item]}</span>
                <CountBox count={counts[item]} active={selected} />
              </button>
            </li>
          );
        })}
      </ul>
      {children}
    </nav>
  );
}

/**
 * The rail on phones and tablets: a liquid-glass dock at the bottom edge, four 44 px+ targets
 * with icon, label and count, above the home indicator (safe-area padding).
 */
export function DeckDock({ counts, active, onSelect }: RailProps) {
  return (
    <nav
      aria-label="Deck sections"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <GlassControl focusRing={false} radius={24} className="pointer-events-auto mx-auto max-w-md">
        {/* A dark body inside the glass: page content scrolls under the dock, and its labels must
            stay readable over whatever passes behind (the rim still bends the light). */}
        <ul className="grid grid-cols-4 gap-1 rounded-[24px] bg-background/70 p-1">
          {RAIL_ITEMS.map((item) => {
            const selected = item === active;
            const Icon = ICONS[item];
            return (
              <li key={item}>
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  aria-label={accessibleName(item, counts[item])}
                  onClick={() => onSelect(item)}
                  className={cn(
                    'flex min-h-14 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-[20px] font-mono text-[10px] tracking-[0.12em] uppercase transition-colors duration-200',
                    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                    selected ? 'bg-foreground/12 text-foreground' : 'text-foreground/80',
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon aria-hidden="true" className="size-4" />
                    <span aria-hidden="true" className="tabular-nums">
                      {countText(counts[item])}
                    </span>
                  </span>
                  <span aria-hidden="true">{LABELS[item]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </GlassControl>
    </nav>
  );
}

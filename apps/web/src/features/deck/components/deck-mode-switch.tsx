'use client';

import { Briefcase, Globe2, ListOrdered, Table2, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, type KeyboardEvent } from 'react';
import { GlassControl } from '@/components/glass';
import { cn } from '@/lib/utils';
import { DECK_VIEW_LABELS, DECK_VIEWS, type DeckView } from '../view';

const ICONS: Record<DeckView, LucideIcon> = {
  commands: ListOrdered,
  markets: Table2,
  holdings: Briefcase,
  globe: Globe2,
};

/** Id of the region the tabs control; the stage carries it. */
export const DECK_STAGE_ID = 'deck-stage';

/**
 * The deck's mode switch: one liquid-glass pill with four tabs (WAI-ARIA tabs, automatic
 * activation, roving tab stop, ← → Home End). The selected tab is a cold-white pill that slides
 * between tabs (a shared layout animation; instant under reduced motion).
 */
export function DeckModeSwitch({
  view,
  onChange,
  idPrefix = 'deck-tab',
  className,
}: {
  view: DeckView;
  onChange: (view: DeckView) => void;
  /** Tab id prefix: the deck renders one switch in the header (desktop) and one in the page. */
  idPrefix?: string;
  className?: string;
}) {
  const refs = useRef<Partial<Record<DeckView, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = DECK_VIEWS.indexOf(view);
    const last = DECK_VIEWS.length - 1;
    const target =
      event.key === 'ArrowRight'
        ? DECK_VIEWS[index === last ? 0 : index + 1]
        : event.key === 'ArrowLeft'
          ? DECK_VIEWS[index === 0 ? last : index - 1]
          : event.key === 'Home'
            ? DECK_VIEWS[0]
            : event.key === 'End'
              ? DECK_VIEWS[last]
              : undefined;
    if (!target) return;
    event.preventDefault();
    onChange(target);
    refs.current[target]?.focus();
  };

  return (
    <GlassControl focusRing={false} className={cn('p-1', className)}>
      <div role="tablist" aria-label="Deck view" className="flex items-center gap-0.5">
        {DECK_VIEWS.map((item) => {
          const selected = item === view;
          const Icon = ICONS[item];
          return (
            <button
              key={item}
              ref={(node) => {
                refs.current[item] = node;
              }}
              type="button"
              role="tab"
              id={`${idPrefix}-${item}`}
              aria-selected={selected}
              aria-controls={DECK_STAGE_ID}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(item)}
              onKeyDown={onKeyDown}
              className={cn(
                'relative isolate inline-flex h-11 min-w-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm transition-colors duration-200 outline-none',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                selected
                  ? 'text-primary-foreground focus-visible:outline-primary-foreground'
                  : 'text-foreground/80 hover:text-foreground',
              )}
            >
              {selected ? (
                <motion.span
                  layoutId={`${idPrefix}-pill`}
                  aria-hidden="true"
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                  className="absolute inset-0 -z-10 rounded-full bg-foreground shadow-[0_0_24px_-6px_var(--glow)]"
                />
              ) : null}
              <Icon aria-hidden="true" className="size-4" />
              <span>{DECK_VIEW_LABELS[item]}</span>
            </button>
          );
        })}
      </div>
    </GlassControl>
  );
}

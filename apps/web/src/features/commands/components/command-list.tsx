'use client';

import type { Command } from '@reiy/core';
import { Radar, RefreshCw, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { CommandFeed } from '../hooks';
import { CommandCard } from './command-card';

/** Enter eases out, exit eases in, both within 300 ms (design-system.md §5). */
const ENTER = { duration: 0.28, ease: 'easeOut' } as const;
const EXIT = { duration: 0.18, ease: 'easeIn' } as const;
/** Cards land one after another, 60 ms apart (five cards stay under 300 ms of delay). */
const STAGGER_S = 0.06;

/** The dark surface every feed block shares: a faint top sheen over black, one hairline edge. */
const SURFACE = 'rounded-2xl border border-border bg-linear-to-b from-card to-background';

export function CommandList({
  feed,
  onOpen,
  onAction,
}: {
  feed: Pick<CommandFeed, 'loaded' | 'commands' | 'connection' | 'retry'>;
  onOpen: (command: Command) => void;
  onAction: (command: Command) => void;
}) {
  const { loaded, commands, connection, retry } = feed;
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <div className="flex flex-col gap-4">
      {connection === 'failed' ? <FeedError onRetry={retry} /> : null}

      {connection === 'reconnecting' && loaded ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-warning/25 bg-warning/12 px-4 py-3 text-sm text-warning"
        >
          <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
          Reconnecting… These commands may be out of date.
        </p>
      ) : null}

      {!loaded ? (
        connection === 'failed' ? null : (
          <FeedSkeleton />
        )
      ) : commands.length === 0 ? (
        <FeedEmpty />
      ) : (
        // "user": transforms and layout moves are skipped with prefers-reduced-motion. The list item
        // owns layout moves and the exit; BlurFade owns the entrance, and is left out entirely with
        // reduced motion so cards appear at once.
        <MotionConfig reducedMotion="user">
          <ul aria-label="Commands" className="flex flex-col gap-4">
            <AnimatePresence initial={false} mode="popLayout">
              {commands.map((command, index) => (
                <motion.li
                  key={command.id}
                  layout="position"
                  initial={false}
                  exit={{ opacity: 0, transition: EXIT }}
                  transition={ENTER}
                >
                  <Entrance index={index} animate={!reduceMotion}>
                    <CommandCard
                      command={command}
                      onOpen={onOpen}
                      onAction={onAction}
                      featured={index === 0}
                    />
                  </Entrance>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </MotionConfig>
      )}
    </div>
  );
}

function Entrance({
  index,
  animate,
  children,
}: {
  index: number;
  animate: boolean;
  children: ReactNode;
}) {
  if (!animate) return <>{children}</>;
  return (
    <BlurFade
      data-testid="command-entrance"
      direction="up"
      offset={10}
      blur="8px"
      duration={0.28}
      delay={index * STAGGER_S}
    >
      {children}
    </BlurFade>
  );
}

/** Three placeholder cards with the real card's spacing, so nothing jumps when data lands. */
export function FeedSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">Loading commands…</span>
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          data-testid="command-skeleton"
          className={cn(SURFACE, 'flex flex-col gap-5 p-5 md:p-7')}
        >
          <Skeleton className="h-6 w-28 rounded-full bg-secondary motion-reduce:animate-none" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-7 w-full bg-secondary motion-reduce:animate-none" />
            <Skeleton className="h-7 w-2/3 bg-secondary motion-reduce:animate-none" />
          </div>
          <div className="flex items-end justify-between gap-4">
            <Skeleton className="h-4 w-1/2 bg-secondary motion-reduce:animate-none" />
            <Skeleton className="h-11 w-24 rounded-lg bg-secondary motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A round, hairline-ringed icon: the one visual of the empty and error states. */
function StateIcon({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-12 shrink-0 items-center justify-center rounded-full border border-border-strong bg-linear-to-b from-secondary to-card shadow-lg shadow-black"
    >
      {children}
    </span>
  );
}

function FeedEmpty() {
  return (
    <div className={cn(SURFACE, 'flex flex-col items-center gap-4 px-6 py-14 text-center')}>
      <StateIcon>
        <Radar className="size-5 text-muted-foreground" />
      </StateIcon>
      <div className="flex flex-col gap-2">
        <p className="text-lg text-foreground">Nothing to act on right now.</p>
        <p className="text-sm text-muted-foreground">
          Buy commands appear when the US market is closed. Safety alerts appear at any time.
        </p>
      </div>
    </div>
  );
}

function FeedError({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className={cn(
        SURFACE,
        'flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between md:p-7',
      )}
    >
      <div className="flex items-start gap-4">
        <StateIcon>
          <TriangleAlert className="size-5 text-warning" />
        </StateIcon>
        <div className="flex flex-col gap-1">
          <p className="text-base text-foreground">The feed could not start.</p>
          {/* EventSource exposes no status code, so the cause is unknown here: keep it neutral
              (a config or upstream outage must not read as the user's fault). */}
          <p className="text-sm text-muted-foreground">
            Live market data is unavailable right now. Try again in a moment.
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        onClick={onRetry}
        className="h-11 cursor-pointer self-start px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:self-auto"
      >
        Try again
      </Button>
    </div>
  );
}

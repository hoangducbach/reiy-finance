'use client';

import type { Command } from '@reiy/core';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CommandFeed } from '../hooks';
import { CommandCard } from './command-card';

/** Enter eases out, exit eases in, both within 300 ms (design-system.md §5). */
const ENTER = { duration: 0.28, ease: 'easeOut' } as const;
const EXIT = { duration: 0.18, ease: 'easeIn' } as const;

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

  return (
    <div className="flex flex-col gap-4">
      {connection === 'failed' ? <FeedError onRetry={retry} /> : null}

      {connection === 'reconnecting' && loaded ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl bg-warning/12 px-4 py-3 text-sm text-warning"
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
        // "user": transforms and layout moves are skipped with prefers-reduced-motion; opacity
        // changes stay, so items still appear and leave without sliding.
        <MotionConfig reducedMotion="user">
          <ul aria-label="Commands" className="flex flex-col gap-4">
            <AnimatePresence initial={false} mode="popLayout">
              {commands.map((command) => (
                <motion.li
                  key={command.id}
                  layout="position"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0, transition: ENTER }}
                  exit={{ opacity: 0, transition: EXIT }}
                  transition={ENTER}
                >
                  <CommandCard command={command} onOpen={onOpen} onAction={onAction} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </MotionConfig>
      )}
    </div>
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
          className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 md:p-7"
        >
          <Skeleton className="h-6 w-28 rounded-full" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-2/3" />
          </div>
          <div className="flex items-end justify-between gap-4">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-11 w-24 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

function FeedEmpty() {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-border px-6 py-12 text-center">
      <p className="text-lg text-foreground">Nothing to act on right now — markets are calm.</p>
      <p className="text-sm text-muted-foreground">
        New commands show up here on their own when prices move.
      </p>
    </div>
  );
}

function FeedError({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 md:flex-row md:items-center md:justify-between md:p-7"
    >
      <div className="flex items-start gap-3">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="flex flex-col gap-1">
          <p className="text-base text-foreground">The feed could not start.</p>
          <p className="text-sm text-muted-foreground">
            The server turned the request down. Check your wallet, then try again.
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        onClick={onRetry}
        className="h-11 cursor-pointer self-start px-5 md:self-auto"
      >
        Try again
      </Button>
    </div>
  );
}

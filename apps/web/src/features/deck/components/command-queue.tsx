'use client';

import type { Command } from '@reiy/core';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Premium } from '@/components/premium';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { formatPremiumRelative } from '@/features/market/format';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SEVERITY } from './severity';

/** Springs within the 200–500 ms of design-system.md §5; instant under reduced motion. */
export const LAYOUT_SPRING = { type: 'spring', stiffness: 380, damping: 34, mass: 0.9 } as const;

/**
 * The other commands, as compact rows (not cards): logo, title, a severity tick with icon and
 * word, one number. A row is one button; picking it swaps the stage, and the logo travels between
 * the row and the stage (shared layout).
 */
export function CommandQueue({
  commands,
  onSelect,
}: {
  commands: readonly Command[];
  onSelect: (command: Command) => void;
}) {
  return (
    <ul aria-label="Up next" className="flex flex-col">
      <AnimatePresence initial={false}>
        {commands.map((command) => (
          <motion.li
            key={command.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.15, ease: 'easeIn' } }}
            transition={LAYOUT_SPRING}
            className="border-b border-foreground/8 last:border-b-0"
          >
            <QueueRow command={command} onSelect={onSelect} />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function QueueRow({
  command,
  onSelect,
}: {
  command: Command;
  onSelect: (command: Command) => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const severity = SEVERITY[command.severity];
  const Icon = severity.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(command)}
      className={cn(
        'group grid min-h-16 w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 rounded-xl px-3 py-3 text-left transition-colors duration-200',
        'hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      )}
    >
      <motion.span
        layoutId={reduceMotion ? undefined : `logo-${command.id}`}
        className="inline-flex"
      >
        <AssetTokenLogo
          assetImage={command.assetImage}
          fallbackText={command.token.symbol}
          issuerId={command.token.issuerId}
          size="sm"
        />
      </motion.span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-[15px] text-foreground/90 group-hover:text-foreground">
          {command.title}
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.14em] uppercase',
            severity.text,
          )}
        >
          <span aria-hidden="true" className={cn('h-3 w-0.5 rounded-full', severity.tick)} />
          <Icon aria-hidden="true" className="size-3.5" />
          {severity.label}
        </span>
      </span>
      <span className="font-mono text-sm text-muted-foreground tabular-nums">
        <RowMetric command={command} />
      </span>
    </button>
  );
}

function RowMetric({ command }: { command: Command }) {
  const premium = command.metrics.premiumPct;
  if (premium === null) return <>{formatUsd(command.metrics.priceUsd)}</>;
  if (command.action.kind === 'buy') return <>{formatPremiumRelative(premium)} close</>;
  return <Premium value={premium} suffix="" />;
}

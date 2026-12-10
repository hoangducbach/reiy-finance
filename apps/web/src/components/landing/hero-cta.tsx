'use client';

import { ArrowDown, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { GlassControl } from '@/components/glass';
import { cn } from '@/lib/utils';
import { COMMANDS_HREF, scrollToCommands } from './scroll-to-commands';

/** Inner link of a glass CTA: the glass draws the focus ring, so the link draws none. */
const CTA_LINK =
  'inline-flex h-12 items-center gap-2 px-6 text-sm font-medium tracking-[-0.01em] outline-none';

/**
 * The hero's two actions in liquid glass: "See commands" scrolls to the feed on this page (the
 * bright, primary one: acting starts there); "Open the deck" goes to the full Command Deck.
 */
export function HeroCta({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-3', className)}>
      <GlassControl tone="bright">
        <a href={COMMANDS_HREF} onClick={scrollToCommands} className={CTA_LINK}>
          See commands
          <ArrowDown aria-hidden="true" className="size-4" />
        </a>
      </GlassControl>
      <GlassControl>
        <Link href="/app" className={CTA_LINK}>
          Open the deck
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </GlassControl>
    </div>
  );
}

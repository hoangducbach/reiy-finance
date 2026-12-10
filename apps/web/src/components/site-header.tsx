'use client';

import { useMotionValueEvent, useScroll } from 'motion/react';
import Link from 'next/link';
import { useState } from 'react';
import { WalletButton } from '@/features/wallet/components/wallet-button';
import { cn } from '@/lib/utils';

/** Scroll distance (px) after which content passes under the header and it turns to glass. */
export const HEADER_GLASS_AFTER_PX = 8;

/**
 * Fixed header. At the top of the page it is transparent so the hero's light runs behind it; once
 * content scrolls under it, it becomes a glass bar (blur plus a translucent fill and a hairline).
 */
export function SiteHeader() {
  const { scrollY } = useScroll();
  const [glass, setGlass] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setGlass(y > HEADER_GLASS_AFTER_PX));

  return (
    <header
      data-glass={glass}
      className={cn(
        'fixed inset-x-0 top-0 z-30 border-b transition-[background-color,border-color,backdrop-filter] duration-300 motion-reduce:transition-none',
        glass
          ? 'border-border/70 bg-background/85 backdrop-blur-xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/55'
          : 'border-transparent bg-transparent',
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-5 md:px-8">
        <div className="flex min-w-0 items-baseline gap-4">
          <Link
            href="/"
            className="rounded-sm font-mono text-sm font-medium tracking-[0.32em] text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            REIY
          </Link>
          <span className="hidden truncate font-mono text-xs tracking-[0.16em] text-foreground/75 uppercase md:inline">
            [ Tokenized US stocks on Solana ]
          </span>
        </div>
        <WalletButton />
      </div>
    </header>
  );
}

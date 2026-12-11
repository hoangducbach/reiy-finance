'use client';

import { useMotionValueEvent, useScroll } from 'motion/react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { WalletButton } from '@/features/wallet/components/wallet-button';
import { cn } from '@/lib/utils';

/** Scroll distance (px) after which content passes under the header and it turns to glass. */
export const HEADER_GLASS_AFTER_PX = 8;

/** The two screens: the landing and the Command Deck. */
const NAV = [
  { href: '/', label: 'Home' },
  { href: '/app', label: 'App' },
] as const;

export interface SiteHeaderProps {
  /** Centre slot, e.g. the Command Deck's mode switch. Replaces the tagline. */
  children?: ReactNode;
  /** Full app width (1440 px) instead of the landing's reading width. */
  wide?: boolean;
  /**
   * Desktop only: the content spans the viewport with the 20 px edge padding of the floating
   * glass panels (Command Deck Globe mode), so the logo and wallet line up with them.
   */
  fullBleed?: boolean;
}

/**
 * Fixed header. At the top of the page it is transparent so the hero's light runs behind it; once
 * content scrolls under it, it becomes a glass bar (blur plus a translucent fill and a hairline).
 */
export function SiteHeader({ children, wide = false, fullBleed = false }: SiteHeaderProps = {}) {
  const { scrollY } = useScroll();
  const [glass, setGlass] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setGlass(y > HEADER_GLASS_AFTER_PX));
  const pathname = usePathname();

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
      <div
        data-header-layout={fullBleed ? 'full-bleed' : wide ? 'wide' : 'reading'}
        className={cn(
          'mx-auto flex h-16 w-full items-center justify-between gap-4 px-5 md:px-8',
          wide ? 'max-w-[1440px]' : 'max-w-5xl',
          // Same edge as the panels' `left-5` / `right-5`, at every desktop width.
          fullBleed && 'lg:max-w-none lg:px-5',
        )}
      >
        <div className="flex min-w-0 items-center gap-5">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-sm font-mono text-sm font-medium tracking-[0.32em] text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Image
              src="/brands/dark/icon.svg"
              alt=""
              width={24}
              height={24}
              className="size-6"
              priority
              unoptimized
            />
            REIY
          </Link>
          <nav aria-label="Main">
            <ul className="flex items-center">
              {NAV.map((item) => {
                const current = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={current ? 'page' : undefined}
                      className={cn(
                        'inline-flex h-11 min-w-11 items-center justify-center rounded-md px-2.5 font-mono text-xs tracking-[0.16em] uppercase transition-colors duration-200',
                        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                        current
                          ? 'text-foreground underline decoration-foreground/50 underline-offset-[6px]'
                          : 'text-foreground/75 hover:text-foreground',
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          {children ? null : (
            <span className="hidden truncate font-mono text-xs tracking-[0.16em] text-foreground/75 uppercase lg:inline">
              [ Tokenized US stocks on Solana ]
            </span>
          )}
        </div>
        {children}
        <WalletButton />
      </div>
    </header>
  );
}

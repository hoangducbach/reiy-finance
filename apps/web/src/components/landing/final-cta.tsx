'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { HoverBorderGradient } from '@/components/ui/hover-border-gradient';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { cn } from '@/lib/utils';
import { Eyebrow } from './eyebrow';
import { Key } from './key';
import { usePrefersReducedMotion } from './motion';
import { RevealHeading } from './reveal-heading';
import { COMMANDS_HREF, scrollToCommands } from './scroll-to-commands';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** The secondary action: outlined, white text (design-system.md §2.1). */
const DECK_LINK = cn(
  'inline-flex h-12 items-center gap-2 rounded-full border border-border-strong px-6 text-sm font-medium text-foreground transition-colors duration-200 hover:bg-foreground/8',
  FOCUS,
);

/**
 * The closing call to action: one large liquid-glass panel over steel light, a headline that
 * writes itself in once, and two actions. "Start with $10" (Aceternity `HoverBorderGradient`,
 * turned grey) scrolls back to the feed; "Open the deck" goes to the full Command Deck. Under
 * reduced motion the button keeps its look without the travelling light.
 */
export function FinalCta() {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <section
      aria-labelledby="final-cta-heading"
      className="relative isolate mx-auto w-full max-w-6xl px-5 pt-8 pb-28 md:px-8 md:pb-36"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 bottom-16 -z-10 bg-[radial-gradient(45%_60%_at_30%_40%,color-mix(in_oklab,var(--glow)_15%,transparent),transparent_70%),radial-gradient(35%_55%_at_75%_65%,color-mix(in_oklab,var(--glow)_10%,transparent),transparent_70%)]"
      />
      <LiquidGlass
        data-slot="final-cta-panel"
        radius={32}
        tint={0.04}
        bevelDepth={24}
        scale={40}
        aberration={2}
        frost={1.2}
        className="border border-foreground/10 shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_18%,transparent)] dark:bg-card/70 dark:[@media(prefers-reduced-transparency:reduce)]:bg-card"
        contentClassName="flex flex-col items-center px-6 py-16 text-center sm:px-12 md:py-24"
      >
        <Eyebrow>Start here</Eyebrow>
        <RevealHeading
          id="final-cta-heading"
          text="Your first US stock on Solana is $10 away."
          className="mt-4 max-w-[18ch] text-3xl leading-[1.1] font-light tracking-[-0.03em] text-balance md:text-5xl"
        />
        <p className="mt-5 max-w-[44ch] text-base leading-relaxed text-muted-foreground">
          Pick a command, review, sign. <Key>No SOL needed</Key> for gas.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          {reduceMotion ? (
            <a
              href={COMMANDS_HREF}
              onClick={scrollToCommands}
              className={cn(
                'inline-flex h-12 items-center rounded-full border border-foreground/40 bg-background px-6 text-sm font-medium text-foreground',
                FOCUS,
              )}
            >
              Start with $10
            </a>
          ) : (
            <HoverBorderGradient
              as="a"
              // The vendored props type has no `href`; the element it renders takes it.
              {...{ href: COMMANDS_HREF }}
              onClick={scrollToCommands}
              duration={1.6}
              // Grey: the vendored hover light is blue, and the page is monochrome.
              containerClassName={cn(
                'border-foreground/15 grayscale dark:bg-foreground/15 [&>div:last-child]:bg-background',
                FOCUS,
              )}
              className="flex h-11 items-center bg-background px-6 text-sm font-medium text-foreground"
            >
              Start with $10
            </HoverBorderGradient>
          )}
          <Link href="/app" className={DECK_LINK}>
            Open the deck
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </LiquidGlass>
    </section>
  );
}

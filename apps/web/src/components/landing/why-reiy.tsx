'use client';

import { MotionConfig } from 'motion/react';
import type { ComponentType, ReactNode } from 'react';
import { BentoGrid, BentoGridItem } from '@/components/ui/bento-grid';
import { FROSTED_PANEL } from '@/components/glass';
import { cn } from '@/lib/utils';
import { Eyebrow } from './eyebrow';
import { Key } from './key';
import {
  BestTokenArt,
  BlinkArt,
  CommandsArt,
  GaslessArt,
  PushedArt,
  SafetyArt,
} from './illustrations/feature-art';
import { RevealHeading } from './reveal-heading';

export interface Feature {
  title: string;
  /** One short line; key terms in `<Key>` read brighter and bolder than the rest. */
  body: ReactNode;
  Art: ComponentType<{ className?: string }>;
  /** The one large tile. */
  large?: boolean;
}

export const FEATURES: readonly Feature[] = [
  {
    title: 'Commands, not charts',
    body: (
      <>
        Plain sentences like <Key>“Buy NVIDIA 0.9% below the close”</Key>, sized to the pool and
        updated live.
      </>
    ),
    Art: CommandsArt,
    large: true,
  },
  {
    title: 'The best token, picked for you',
    body: (
      <>
        <Key>xStocks</Key> or <Key>Ondo</Key>: you get the one with more shares.
      </>
    ),
    Art: BestTokenArt,
  },
  {
    title: '0 SOL for gas',
    body: (
      <>
        Trades of <Key>$10+ in USDC</Key> are gasless through <Key>Jupiter</Key>.
      </>
    ),
    Art: GaslessArt,
  },
  {
    title: 'Checked before you sign',
    body: (
      <>
        Every trade reads the <Key>Token-2022</Key> mint first.
      </>
    ),
    Art: SafetyArt,
  },
  {
    title: 'Pushed, never polled',
    body: (
      <>
        Prices and commands <Key>stream live</Key> to your screen.
      </>
    ),
    Art: PushedArt,
  },
  {
    title: 'Share in one tap',
    body: (
      <>
        Post any stock to <Key>X</Key> or <Key>Telegram</Key> with its own preview card.
      </>
    ),
    Art: BlinkArt,
  },
];

/**
 * Why Reiy: six frosted tiles on the Aceternity bento grid, one large (the Command Feed), each
 * with a line drawing that draws itself on view. Titles are `<h3>` under the section's `<h2>`.
 */
export function WhyReiy() {
  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby="why-reiy-heading"
        className="relative isolate mx-auto w-full max-w-6xl px-5 py-24 md:px-8 md:py-32"
      >
        {/* A faint steel light behind the grid, so the frosted tiles have something to frost. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_45%_at_30%_35%,color-mix(in_oklab,var(--glow)_9%,transparent),transparent_70%),radial-gradient(40%_35%_at_85%_80%,color-mix(in_oklab,var(--glow)_6%,transparent),transparent_70%)]"
        />
        <Eyebrow>Why Reiy</Eyebrow>
        <RevealHeading
          id="why-reiy-heading"
          text="Built so the next trade is obvious."
          className="mt-4 max-w-[20ch] text-3xl leading-[1.1] font-light tracking-[-0.03em] text-balance md:text-5xl"
        />
        <BentoGrid className="mt-12 max-w-none md:mt-16 md:auto-rows-[17rem]">
          {FEATURES.map(({ title, body, Art, large }) => (
            <BentoGridItem
              key={title}
              className={cn(
                FROSTED_PANEL,
                'space-y-5 rounded-2xl p-6 dark:border-foreground/10 dark:bg-card/55 dark:shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_10%,transparent)]',
                large && 'md:col-span-2 md:row-span-2',
              )}
              header={
                <div className="flex min-h-28 flex-1 items-center justify-center">
                  <Art
                    className={cn('h-full max-h-32 w-full', large && 'max-h-none md:max-h-[22rem]')}
                  />
                </div>
              }
              title={
                <h3 className="text-lg font-medium tracking-[-0.02em] text-foreground">{title}</h3>
              }
              description={
                <p className="max-w-[46ch] text-sm leading-relaxed text-muted-foreground">{body}</p>
              }
            />
          ))}
        </BentoGrid>
      </section>
    </MotionConfig>
  );
}

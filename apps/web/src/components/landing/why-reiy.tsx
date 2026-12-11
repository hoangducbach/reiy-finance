'use client';

import { MotionConfig } from 'motion/react';
import type { ComponentType } from 'react';
import { BentoGrid, BentoGridItem } from '@/components/ui/bento-grid';
import { FROSTED_PANEL } from '@/components/glass';
import { cn } from '@/lib/utils';
import { Eyebrow } from './eyebrow';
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
  body: string;
  Art: ComponentType<{ className?: string }>;
  /** The one large tile. */
  large?: boolean;
}

export const FEATURES: readonly Feature[] = [
  {
    title: 'Commands, not charts',
    body: 'Plain-language commands such as “Buy NVIDIA 0.9% below the NYSE close”, each with a size the pool can take. They update as the market moves.',
    Art: CommandsArt,
    large: true,
  },
  {
    title: 'The best token, picked for you',
    body: 'Reiy quotes xStocks and Ondo side by side and takes the one that gives you more shares after fees.',
    Art: BestTokenArt,
  },
  {
    title: '0 SOL for gas',
    body: 'Trades of about $10 or more from USDC are gasless, so a new wallet needs no SOL.',
    Art: GaslessArt,
  },
  {
    title: 'Checked before you sign',
    body: 'Each trade first reads the Token-2022 mint: pause, multiplier window, permanent delegate and transfer hook.',
    Art: SafetyArt,
  },
  {
    title: 'Pushed, never polled',
    body: 'Prices, safety checks and commands stream to your screen the moment they change.',
    Art: PushedArt,
  },
  {
    title: 'Share it as a Blink',
    body: 'Share any listed stock as a Solana Blink that friends can buy from right inside a post.',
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

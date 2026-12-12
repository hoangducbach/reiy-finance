'use client';

import { MotionConfig } from 'motion/react';
import type { ComponentType, ReactNode } from 'react';
import { FROSTED_PANEL } from '@/components/glass';
import { BlurFade } from '@/components/ui/blur-fade';
import { cn } from '@/lib/utils';
import { Eyebrow } from './eyebrow';
import { Key } from './key';
import { PickArt, ReviewArt, SignArt } from './illustrations/feature-art';
import { usePrefersReducedMotion } from './motion';

export interface Step {
  title: string;
  body: ReactNode;
  Art: ComponentType<{ className?: string }>;
}

export const STEPS: readonly Step[] = [
  {
    title: 'Pick a command',
    body: (
      <>
        From the <Key>feed</Key>, or any stock in the deck.
      </>
    ),
    Art: PickArt,
  },
  {
    title: 'Review the order',
    body: (
      <>
        <Key>Best token</Key>, shares after fees and the <Key>safety check</Key> on one screen.
      </>
    ),
    Art: ReviewArt,
  },
  {
    title: 'Sign in your wallet',
    body: (
      <>
        You approve; it lands on <Key>Solana</Key>, linked on Solscan.
      </>
    ),
    Art: SignArt,
  },
];

/**
 * How it works: three frosted steps in an ordered list, fading in from a blur one after another
 * (Magic UI `BlurFade`), each with a small line drawing. A plain list rather than a sticky
 * scroll: it works the same with touch, keyboard and zoom. Static under reduced motion.
 */
export function HowItWorks() {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby="how-heading"
        className="mx-auto w-full max-w-6xl px-5 py-24 md:px-8 md:py-32"
      >
        <Eyebrow>How it works</Eyebrow>
        <h2
          id="how-heading"
          className="mt-4 max-w-[22ch] text-3xl leading-[1.1] font-light tracking-[-0.03em] text-balance text-foreground md:text-5xl"
        >
          Three steps from a command to a filled order.
        </h2>
        <ol className="mt-12 grid gap-4 md:mt-16 md:grid-cols-3">
          {STEPS.map(({ title, body, Art }, index) => (
            <li key={title} className="flex">
              <Reveal index={index} still={reduceMotion}>
                <div className="flex items-center justify-between">
                  <span
                    aria-hidden="true"
                    className="font-mono text-xs tracking-[0.16em] text-muted-foreground"
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>
                <Art className="mt-4 h-24 w-full" />
                <h3 className="mt-6 text-lg font-medium tracking-[-0.02em] text-foreground">
                  <span className="sr-only">Step {index + 1}: </span>
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>
    </MotionConfig>
  );
}

const STEP_CARD = cn(FROSTED_PANEL, 'flex w-full flex-col rounded-2xl p-6');

function Reveal({
  index,
  still,
  children,
}: {
  index: number;
  still: boolean;
  children: ReactNode;
}) {
  if (still) return <div className={STEP_CARD}>{children}</div>;
  return (
    <BlurFade
      inView
      delay={index * 0.12}
      duration={0.5}
      offset={12}
      direction="up"
      className={STEP_CARD}
    >
      {children}
    </BlurFade>
  );
}

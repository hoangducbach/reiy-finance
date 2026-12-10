'use client';

import { MotionConfig } from 'motion/react';
import { FlipWords } from '@/components/ui/flip-words';
import { cn } from '@/lib/utils';
import { usePrefersReducedMotion } from './motion';

/** The stocks the hero line cycles through; the first one is the static word. */
export const HERO_FLIP_WORDS = ['NVIDIA', 'Tesla', 'Apple', 'the S&P 500', 'Microsoft'];

/** What assistive tech reads instead of the flipping line. */
export const HERO_FLIP_SENTENCE = 'Own NVIDIA, Tesla, Apple, the S&P 500 and Microsoft on Solana.';

/**
 * "Own [NVIDIA | Tesla | ...] on Solana." under the hero headline (Aceternity `FlipWords`).
 * Screen readers get one static sentence; the flipping copy is hidden from them so it never
 * announces a new word every few seconds. Under reduced motion the first word stays put.
 * A `div`, not a `p`: the vendored words render block elements.
 */
export function HeroFlip({ className }: { className?: string }) {
  const reduceMotion = usePrefersReducedMotion();
  const [first] = HERO_FLIP_WORDS;

  return (
    <div
      className={cn(
        'text-lg leading-snug font-light tracking-[-0.01em] text-muted-foreground md:text-2xl',
        className,
      )}
    >
      <p className="sr-only">{HERO_FLIP_SENTENCE}</p>
      <div aria-hidden="true" data-testid="hero-flip-visual">
        Own{' '}
        {reduceMotion ? (
          <span className="font-normal text-foreground">{first} </span>
        ) : (
          <MotionConfig reducedMotion="user">
            <FlipWords
              words={HERO_FLIP_WORDS}
              duration={3200}
              // The vendored default paints neutral-100; the word takes the foreground token.
              className="px-0 font-normal text-foreground dark:text-foreground"
            />
          </MotionConfig>
        )}
        on Solana.
      </div>
    </div>
  );
}

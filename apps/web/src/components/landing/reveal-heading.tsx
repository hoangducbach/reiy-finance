'use client';

import { useInView } from 'motion/react';
import { useRef } from 'react';
import { TextGenerateEffect } from '@/components/ui/text-generate-effect';
import { cn } from '@/lib/utils';
import { usePrefersReducedMotion } from './motion';

/**
 * Makes the vendored effect inherit the heading's type: it hard-codes a 2xl bold white line, a
 * top margin and white words. The words take `--foreground` instead of raw white.
 */
const INHERIT_TYPE =
  'font-[inherit] [&_div]:[font-size:inherit] [&_div]:[line-height:inherit] [&_div]:[letter-spacing:inherit] [&>div]:mt-0 dark:[&_span]:text-foreground';

export interface RevealHeadingProps {
  /** The heading text; also the visible words. */
  text: string;
  id: string;
  /** Type classes for the heading (size, weight, tracking); the effect inherits them. */
  className?: string;
}

/**
 * A section `<h2>` whose words fade in from a blur once, the first time it scrolls into view
 * (Aceternity `TextGenerateEffect`). Assistive tech reads the plain heading; the animated words
 * are hidden from it. Under reduced motion the words are simply there.
 */
export function RevealHeading({ text, id, className }: RevealHeadingProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduceMotion = usePrefersReducedMotion();

  return (
    <div ref={ref} className={cn('text-foreground', className)}>
      <h2 id={id} className="sr-only">
        {text}
      </h2>
      <div aria-hidden="true" data-testid={`${id}-visual`}>
        {reduceMotion ? (
          <div>{text}</div>
        ) : inView ? (
          <TextGenerateEffect words={text} duration={0.5} className={INHERIT_TYPE} />
        ) : (
          // Same words, same box, invisible: the layout does not move when the effect mounts.
          <div className="opacity-0">{text}</div>
        )}
      </div>
    </div>
  );
}

'use client';

import { lazy } from 'react';
import { cn } from '@/lib/utils';
import { ChromeText } from './chrome-text';
import { ThreeStage } from './three-stage';

// The only path to three/R3F for the hero: a separate chunk, fetched after the gate opens.
const HeroWordmarkScene = lazy(() => import('./hero-wordmark-scene'));

/**
 * The landing's chrome wordmark. The box is reserved by `className` (give it a height), so the
 * swap from the 2D chrome text to the canvas never shifts the layout. Decorative until the 3D
 * loads: the page's real heading is the `<h1>` next to it.
 */
export function HeroWordmark({ className }: { className?: string }) {
  return (
    <ThreeStage
      className={className}
      fallback={<HeroWordmarkFallback />}
      scene={(props) => <HeroWordmarkScene {...props} />}
    />
  );
}

export function HeroWordmarkFallback({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('flex size-full items-center justify-center', className)}>
      <ChromeText className="text-[clamp(5rem,22vw,15rem)] leading-none font-semibold tracking-[-0.02em]">
        REIY
      </ChromeText>
    </div>
  );
}

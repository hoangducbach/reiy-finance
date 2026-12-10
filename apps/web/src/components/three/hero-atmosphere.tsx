'use client';

import { MotionConfig } from 'motion/react';
import { Particles } from '@/components/ui/particles';
import { Spotlight } from '@/components/ui/spotlight-new';
import { useMediaQuery } from '@/hooks/use-media-query';
import { REDUCED_MOTION_QUERY } from './use-three-gate';

// The Aceternity spotlight beams in the cool-neutral palette (glow and foreground tokens).
const BEAM = {
  gradientFirst:
    'radial-gradient(68.54% 68.72% at 55.02% 31.46%, color-mix(in oklab, var(--glow) 12%, transparent) 0, color-mix(in oklab, var(--foreground) 2%, transparent) 50%, transparent 80%)',
  gradientSecond:
    'radial-gradient(50% 50% at 50% 50%, color-mix(in oklab, var(--glow) 8%, transparent) 0, color-mix(in oklab, var(--foreground) 2%, transparent) 80%, transparent 100%)',
  gradientThird:
    'radial-gradient(50% 50% at 50% 50%, color-mix(in oklab, var(--foreground) 4%, transparent) 0, color-mix(in oklab, var(--foreground) 1%, transparent) 80%, transparent 100%)',
};

/**
 * The hero's light: a top spotlight glow (design-system.md §2.3), the drifting Aceternity beams
 * and sparse white Magic UI particles. Decorative and behind the content. Under reduced motion
 * the beams stand still and the particles (a continuous animation) are not rendered.
 */
export function HeroAtmosphere() {
  // Hydration-safe (false on the server and the first render), unlike motion's hook.
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* Steel-blue light from above, brightest past the top edge (design-system.md §2.3). Its
          strength is capped so header text keeps 4.5:1 over it; phones get a softer, wider glow
          because the header's text sits nearer the middle there. */}
      <div className="absolute inset-0 bg-[radial-gradient(140%_55%_at_50%_-30%,color-mix(in_oklab,var(--glow)_46%,transparent),color-mix(in_oklab,var(--glow)_16%,transparent)_45%,transparent_80%)] md:bg-[radial-gradient(70%_80%_at_50%_-28%,var(--glow),color-mix(in_oklab,var(--glow)_48%,transparent)_34%,color-mix(in_oklab,var(--glow)_12%,transparent)_60%,transparent_82%)]" />
      <MotionConfig reducedMotion="user">
        <Spotlight {...BEAM} duration={9} xOffset={80} />
      </MotionConfig>
      {!reducedMotion && (
        <Particles className="absolute inset-0 opacity-60" quantity={70} staticity={60} ease={60} />
      )}
      {/* Above the beams (z-40 inside the vendored spotlight), so the hero melts into the page. */}
      <div className="absolute inset-x-0 bottom-0 z-50 h-48 bg-linear-to-b from-transparent to-background" />
    </div>
  );
}

'use client';

import { useReducedMotion } from 'motion/react';
import { LightRays } from '@/components/ui/light-rays';
import { cn } from '@/lib/utils';

/**
 * The light of the trading surfaces (asset sheet, trade dialog): the pure dark `--background`
 * lit by shaped gradients instead of one flat fill (design-system.md §7, "Trading surfaces").
 *
 * - a key light: an off-axis ellipse of `--glow` from the top-left corner;
 * - a conic sweep: two faint beams fanning from the top-right corner, masked to fade out;
 * - a counter light: a low ellipse from the bottom-right corner;
 * - a horizon arc: the rim of a huge ellipse low on the surface, like light on a curved edge;
 * - optional Magic UI light rays from the top (off under reduced motion; the rest is static).
 *
 * Steel and cold white only: logos stay the only full color. Every layer is decorative
 * (`aria-hidden`, no pointer events). Peaks stay under ~20% `--glow` so muted text keeps ≥ 4.5:1.
 * Render it as the first child of a positioned, isolated surface; it sits at `-z-10`.
 */
export function TradeBackdrop({
  rays = false,
  className,
}: {
  /** Ambient light rays from the top edge (animated, skipped under reduced motion). */
  rays?: boolean;
  className?: string;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <div
      aria-hidden="true"
      data-slot="trade-backdrop"
      className={cn(
        'pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit] bg-background',
        className,
      )}
    >
      <div className="absolute inset-0 bg-[radial-gradient(85%_55%_at_0%_0%,color-mix(in_oklab,var(--glow)_18%,transparent),color-mix(in_oklab,var(--glow)_5%,transparent)_45%,transparent_75%)]" />
      <div className="absolute inset-0 bg-[conic-gradient(from_200deg_at_100%_0%,transparent_0deg,color-mix(in_oklab,var(--glow)_9%,transparent)_22deg,transparent_44deg,transparent_58deg,color-mix(in_oklab,var(--glow)_6%,transparent)_74deg,transparent_96deg)] mask-[radial-gradient(120%_90%_at_100%_0%,black,transparent_80%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(70%_40%_at_100%_100%,color-mix(in_oklab,var(--glow)_10%,transparent),transparent_70%)]" />
      <div className="absolute inset-x-[-40%] top-[62%] h-[120%] rounded-[50%] bg-[radial-gradient(closest-side,transparent_93%,color-mix(in_oklab,var(--foreground)_7%,transparent)_97%,transparent)]" />
      {rays && !reduceMotion ? (
        <LightRays
          data-slot="trade-backdrop-rays"
          count={5}
          blur={40}
          speed={18}
          length="60%"
          color="color-mix(in oklab, var(--glow) 28%, transparent)"
          className="opacity-50"
        />
      ) : null}
    </div>
  );
}

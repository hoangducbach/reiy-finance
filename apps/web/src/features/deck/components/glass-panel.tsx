import type { HTMLAttributes, ReactNode } from 'react';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { cn } from '@/lib/utils';

/**
 * Liquid-glass settings for panels that float over the globe (design-system.md §7.3): a deep
 * rim that bends the globe strongly, chromatic spread kept small, almost no frost, so the dots
 * stay crisp through the glass ("less blur, more refraction").
 */
export const GLASS_PANEL = {
  bevelDepth: 22,
  scale: 64,
  aberration: 2,
  frost: 1.2,
  tint: 0.035,
} as const;

/** The width of clear glass around the tinted body: where the rim bends the light most. */
const RIM = 8;

export interface GlassPanelProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode;
  /** Corner radius in px. */
  radius?: number;
  /** Classes for the tinted body that holds the text. */
  bodyClassName?: string;
}

/**
 * A panel of Aceternity `LiquidGlass` over the globe. The text sits on a dark tinted body inside
 * the clear rim, so it stays ≥ 4.5:1 whatever passes behind (as in the dock). The frosted
 * fallback (Safari, Firefox) and the solid fill under `prefers-reduced-transparency` use tokens.
 */
export function GlassPanel({
  children,
  radius = 24,
  bodyClassName,
  className,
  ...rest
}: GlassPanelProps) {
  return (
    <LiquidGlass
      data-slot="glass-panel"
      radius={radius}
      {...GLASS_PANEL}
      className={cn(
        'flex flex-col',
        'bg-foreground/5 dark:bg-foreground/5 dark:[@media(prefers-reduced-transparency:reduce)]:bg-card',
        'shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_22%,transparent),inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_8%,transparent),0_24px_48px_-24px_var(--background)]',
        className,
      )}
      style={{ padding: RIM }}
      {...rest}
    >
      <div
        className={cn('flex min-h-0 flex-1 flex-col bg-background/64', bodyClassName)}
        style={{ borderRadius: Math.max(0, radius - RIM) }}
      >
        {children}
      </div>
    </LiquidGlass>
  );
}

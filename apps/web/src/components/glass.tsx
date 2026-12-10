import type { ReactNode } from 'react';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { cn } from '@/lib/utils';

/**
 * Frosted panel for cards on the lit trading surfaces (design-system.md §7, "Trading surfaces"):
 * a translucent card over the backdrop, blurred, with a hairline light edge on top. The 55% card
 * fill keeps muted text ≥ 4.5:1 wherever the backdrop's light sits behind it.
 */
export const FROSTED_PANEL =
  'border border-foreground/10 bg-card/55 shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_10%,transparent)] supports-backdrop-filter:backdrop-blur-xl';

/**
 * The same panel without the blur, for surfaces inside a 3D tilt: backdrop-filter would flatten
 * their `preserve-3d` layers.
 */
export const TRANSLUCENT_PANEL =
  'border border-foreground/10 bg-card/60 shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)]';

export type GlassTone = 'clear' | 'bright';

/**
 * Colors per tone for each mode of `LiquidGlass`: `tint` is the white body while it refracts
 * (Chromium), the classes are the frosted fallback (Safari, Firefox) and, under
 * `prefers-reduced-transparency`, a solid token fill. Both fallbacks keep the label ≥ 4.5:1.
 */
const TONE: Record<GlassTone, { tint: number; className: string }> = {
  // Dark glass with light text: controls such as the amount chips and the gasless pill.
  clear: {
    tint: 0.07,
    className:
      'bg-foreground/8 text-foreground dark:bg-foreground/8 dark:[@media(prefers-reduced-transparency:reduce)]:bg-secondary',
  },
  // Light glass with dark text: the one primary action of a step.
  bright: {
    tint: 0.82,
    className:
      'bg-foreground/85 text-primary-foreground dark:bg-foreground/85 dark:[@media(prefers-reduced-transparency:reduce)]:bg-primary',
  },
};

export interface GlassControlProps {
  children: ReactNode;
  tone?: GlassTone;
  /** Corner radius in px; the default is a pill. */
  radius?: number;
  /**
   * Default true: outline the glass while the control inside has keyboard focus. Pass false when
   * the glass holds several controls that each draw their own inset focus outline.
   */
  focusRing?: boolean;
  className?: string;
}

/**
 * Liquid glass around a control (Aceternity `LiquidGlass`). The control inside keeps its own
 * role, name and size; this wrapper draws the focus ring (2 px, offset 2 px) when the control
 * inside has keyboard focus, because the glass clips anything drawn outside the control.
 * Use it for controls and small status pills only, never for panels or text blocks.
 */
export function GlassControl({
  children,
  tone = 'clear',
  radius = 999,
  focusRing = true,
  className,
}: GlassControlProps) {
  const t = TONE[tone];
  return (
    <LiquidGlass
      data-slot="glass-control"
      data-tone={tone}
      radius={radius}
      tint={t.tint}
      bevelDepth={10}
      scale={tone === 'bright' ? 24 : 36}
      aberration={tone === 'bright' ? 1 : 2}
      frost={0.6}
      className={cn(
        t.className,
        'shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_30%,transparent),0_8px_24px_-12px_var(--background)]',
        focusRing &&
          'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
        className,
      )}
    >
      {children}
    </LiquidGlass>
  );
}

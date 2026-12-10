'use client';

import { motion, type Variants } from 'motion/react';
import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { EASE_OUT, usePrefersReducedMotion } from '../motion';

/**
 * Stroke opacities of the landing line art (design-system.md §7, "Landing"): thin strokes in the
 * text color at reduced opacity, so the drawings stay quieter than the copy next to them.
 */
const TONE = { strong: 0.85, base: 0.5, faint: 0.2 } as const;
export type LineTone = keyof typeof TONE;

/** Delay between two steps of a drawing, in seconds. */
const STEP_S = 0.09;

interface Step {
  order: number;
  /** Reduced motion: jump to the drawn state. */
  instant: boolean;
}

const draw: Variants = {
  hidden: { pathLength: 0, opacity: 0 },
  visible: ({ order, instant }: Step) => ({
    pathLength: 1,
    opacity: 1,
    transition: instant
      ? { duration: 0 }
      : {
          pathLength: { delay: order * STEP_S, duration: 0.6, ease: EASE_OUT },
          opacity: { delay: order * STEP_S, duration: 0.2, ease: 'easeOut' },
        },
  }),
};

const fade: Variants = {
  hidden: { opacity: 0 },
  visible: ({ order, instant }: Step) => ({
    opacity: 1,
    transition: instant
      ? { duration: 0 }
      : { delay: order * STEP_S, duration: 0.3, ease: 'easeOut' },
  }),
};

const InstantContext = createContext(false);

export interface LineArtProps {
  /** SVG view box, e.g. `0 0 160 120`. */
  viewBox: string;
  children: ReactNode;
  className?: string;
}

/**
 * A decorative line illustration that draws itself once when it scrolls into view. The text next
 * to it carries the meaning, so the SVG is hidden from assistive tech. Under reduced motion it
 * shows fully drawn, with no animation.
 */
export function LineArt({ viewBox, children, className }: LineArtProps) {
  const instant = usePrefersReducedMotion();
  return (
    <InstantContext.Provider value={instant}>
      <motion.svg
        data-slot="line-art"
        data-instant={instant}
        aria-hidden="true"
        focusable="false"
        viewBox={viewBox}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn('text-foreground', className)}
        initial="hidden"
        {...(instant
          ? { animate: 'visible' }
          : { whileInView: 'visible', viewport: { once: true, amount: 0.4 } })}
      >
        {children}
      </motion.svg>
    </InstantContext.Provider>
  );
}

export interface DrawProps {
  /** Path data. Use `circle()`, `ellipse()` and `roundRect()` for closed shapes. */
  d: string;
  /** Position in the drawing sequence; each step starts 90 ms after the previous one. */
  order?: number;
  tone?: LineTone;
  /** Steel `--glow` instead of the text color, for the one accent stroke of a drawing. */
  glow?: boolean;
  /** Dashed strokes fade in: `pathLength` would override their dash array. */
  dashed?: boolean;
  width?: number;
}

/** One stroke of a `LineArt`, drawn from its start to its end. */
export function Draw({
  d,
  order = 0,
  tone = 'base',
  glow = false,
  dashed = false,
  width,
}: DrawProps) {
  const instant = useContext(InstantContext);
  return (
    <motion.path
      d={d}
      variants={dashed ? fade : draw}
      custom={{ order, instant } satisfies Step}
      strokeOpacity={glow ? 0.9 : TONE[tone]}
      stroke={glow ? 'var(--glow)' : undefined}
      strokeWidth={width}
      strokeDasharray={dashed ? '2 4' : undefined}
    />
  );
}

/** A filled dot (a node, a data point) that fades in at its step. */
export function Dot({
  cx,
  cy,
  r = 1.75,
  order = 0,
  glow = false,
}: {
  cx: number;
  cy: number;
  r?: number;
  order?: number;
  glow?: boolean;
}) {
  const instant = useContext(InstantContext);
  return (
    <motion.circle
      cx={cx}
      cy={cy}
      r={r}
      variants={fade}
      custom={{ order, instant } satisfies Step}
      stroke="none"
      fill={glow ? 'var(--glow)' : 'currentColor'}
      fillOpacity={glow ? 1 : TONE.strong}
    />
  );
}

/** A circle as path data, starting at the top and running clockwise. */
export function circle(cx: number, cy: number, r: number): string {
  return ellipse(cx, cy, r, r);
}

/** An ellipse as path data, starting at the top and running clockwise. */
export function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx} ${cy - ry}a${rx} ${ry} 0 1 1 0 ${2 * ry}a${rx} ${ry} 0 1 1 0 ${-2 * ry}`;
}

/** A rounded rectangle as path data, clockwise from the top-left corner. */
export function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return (
    `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
  );
}

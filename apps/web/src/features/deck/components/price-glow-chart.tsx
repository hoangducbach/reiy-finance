'use client';

import { useId } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import { sparkGeometry, type PricePoint } from '../chart';

const WIDTH = 640;
const HEIGHT = 180;

export interface PriceGlowChartProps {
  points: readonly PricePoint[];
  /** The NYSE close the line is read against. */
  reference: number | null;
  referenceLabel: string;
  loading?: boolean;
  className?: string;
}

/**
 * The stage's line chart: the price as a cold-white line with a steel glow (an SVG blur of the
 * same path), a soft fill under it and the NYSE close as a dashed reference line. Monochrome on
 * purpose: direction and size are in the numbers next to it, with signs and arrows.
 *
 * SVG instead of a chart library: one line and one reference need no axes or crosshair, and it
 * keeps the deck's first load small. The figure is one image for assistive tech, named by its
 * values; the sentence above it says what it means.
 */
export function PriceGlowChart({
  points,
  reference,
  referenceLabel,
  loading = false,
  className,
}: PriceGlowChartProps) {
  const id = useId().replace(/:/g, '');
  const geometry = sparkGeometry(points, reference, WIDTH, HEIGHT);

  if (loading && !geometry) {
    return (
      <Skeleton data-testid="chart-skeleton" className={cn('h-44 w-full rounded-2xl', className)} />
    );
  }
  if (!geometry) {
    return (
      <div
        className={cn(
          'flex h-44 items-center justify-center rounded-2xl border border-dashed border-border font-mono text-xs text-muted-foreground',
          className,
        )}
      >
        No price history yet
      </div>
    );
  }

  const label = `Price from ${formatUsd(geometry.first.v)} to ${formatUsd(geometry.end.v)}${
    reference !== null ? `; ${referenceLabel} ${formatUsd(reference)}` : ''
  }.`;

  return (
    <figure role="img" aria-label={label} className={cn('relative h-44 w-full', className)}>
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--glow)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--glow)" stopOpacity="0" />
          </linearGradient>
          <filter id={`${id}-glow`} x="-10%" y="-40%" width="120%" height="180%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        <path d={geometry.area} fill={`url(#${id}-fill)`} />
        {geometry.referenceY !== null ? (
          <line
            data-testid="chart-reference"
            x1="0"
            x2={WIDTH}
            y1={geometry.referenceY}
            y2={geometry.referenceY}
            stroke="var(--muted-foreground)"
            strokeOpacity="0.7"
            strokeDasharray="4 6"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        <path
          d={geometry.line}
          fill="none"
          stroke="var(--glow)"
          strokeOpacity="0.8"
          strokeWidth="6"
          filter={`url(#${id}-glow)`}
        />
        <path
          data-testid="chart-line"
          d={geometry.line}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* HTML, not SVG: the stretched viewBox would squash a circle and the label. */}
      <span
        aria-hidden="true"
        className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground shadow-[0_0_0_4px_color-mix(in_oklab,var(--glow)_25%,transparent),0_0_18px_var(--glow)]"
        style={{
          left: `${(geometry.last.x / WIDTH) * 100}%`,
          top: `${(geometry.last.y / HEIGHT) * 100}%`,
        }}
      />
      {geometry.referenceY !== null && reference !== null ? (
        <span
          aria-hidden="true"
          className="absolute right-0 -translate-y-[calc(100%+4px)] rounded-full bg-background/80 px-2 py-0.5 font-mono text-[11px] tracking-[0.08em] text-muted-foreground tabular-nums uppercase"
          style={{ top: `${(geometry.referenceY / HEIGHT) * 100}%` }}
        >
          {referenceLabel} {formatUsd(reference)}
        </span>
      ) : null}
    </figure>
  );
}

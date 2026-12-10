'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { GlobeDots } from '../dots';
import { equirectangular } from '../geo';
import type { GlobeAsset } from '../globe-data';
import { SOLANA_NODE } from '../hq-locations';

const WIDTH = 360;
const HEIGHT = 180;

/**
 * The 2D globe: the same land dots on a flat (equirectangular) map with the pins. Shown before
 * the 3D scene loads and, for good, without WebGL. Decorative: the list carries the content, so
 * the pins are clickable for the pointer but not tab stops.
 */
export function GlobeFlatMap({
  dots,
  assets,
  activeId,
  onPick,
  className,
}: {
  dots: GlobeDots | undefined;
  assets: readonly GlobeAsset[];
  activeId: string | null;
  onPick: (assetId: string) => void;
  className?: string;
}) {
  // One path for every dot: a zero-length segment with a round cap draws a dot.
  const land = useMemo(() => {
    if (!dots) return '';
    const parts: string[] = [];
    for (let i = 0; i < dots.count; i += 1) {
      const { x, y } = equirectangular(
        dots.latLng[i * 2] ?? 0,
        dots.latLng[i * 2 + 1] ?? 0,
        WIDTH,
        HEIGHT,
      );
      parts.push(`M${x.toFixed(1)} ${y.toFixed(1)}h0`);
    }
    return parts.join('');
  }, [dots]);
  const solana = equirectangular(SOLANA_NODE.lat, SOLANA_NODE.lng, WIDTH, HEIGHT);

  return (
    <svg
      aria-hidden
      data-testid="globe-flat-map"
      viewBox={`0 ${HEIGHT * 0.05} ${WIDTH} ${HEIGHT * 0.8}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn('size-full', className)}
    >
      <path
        d={land}
        className="stroke-muted-foreground/45"
        strokeWidth={1.1}
        strokeLinecap="round"
      />
      {assets.map((asset) => {
        if (!asset.location) return null;
        const { x, y } = equirectangular(asset.location.lat, asset.location.lng, WIDTH, HEIGHT);
        const active = asset.id === activeId;
        return (
          <g key={asset.id} className="cursor-pointer" onClick={() => onPick(asset.id)}>
            <path
              d={`M${solana.x} ${solana.y}Q${(x + solana.x) / 2} ${Math.min(y, solana.y) - 18} ${x} ${y}`}
              fill="none"
              className={active ? 'stroke-glow/60' : 'stroke-glow/15'}
              strokeWidth={0.4}
            />
            <circle cx={x} cy={y} r={active ? 4 : 2.6} className="fill-glow/20" />
            <circle
              data-pin={asset.id}
              cx={x}
              cy={y}
              r={active ? 1.8 : 1.2}
              className={
                asset.safety === 'alert'
                  ? 'fill-warning'
                  : asset.hasCommand || active
                    ? 'fill-foreground'
                    : 'fill-muted-foreground'
              }
            />
            {/* A larger invisible target for the pointer. */}
            <circle cx={x} cy={y} r={6} fill="transparent" />
          </g>
        );
      })}
      <circle cx={solana.x} cy={solana.y} r={3.2} className="fill-glow/25" />
      <circle cx={solana.x} cy={solana.y} r={1.4} className="fill-glow" />
    </svg>
  );
}

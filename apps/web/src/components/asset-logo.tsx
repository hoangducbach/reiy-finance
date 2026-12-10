'use client';

import { httpsImageUrl } from '@reiy/core';
import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { corsImageUrl } from '@/lib/cors-images';
import { cn } from '@/lib/utils';

export type AssetLogoSize = 'xs' | 'sm' | 'md' | 'lg';

/** Box, fallback text and badge per size. Pixel sizes also go on the `<img>` against shifts. */
const SIZE: Record<AssetLogoSize, { px: number; box: string; text: string; badge: string }> = {
  xs: { px: 20, box: 'size-5', text: 'text-[0.5rem]', badge: 'size-2.5' },
  sm: { px: 32, box: 'size-8', text: 'text-[0.625rem]', badge: 'size-3.5' },
  md: { px: 40, box: 'size-10', text: 'text-xs', badge: 'size-4' },
  lg: { px: 56, box: 'size-14', text: 'text-sm', badge: 'size-5' },
};

export interface AssetLogoProps {
  /** Logo URL; anything but an absolute https URL shows the fallback. */
  src: string | null | undefined;
  /** Ticker or symbol whose first two letters stand in for a missing logo, e.g. `NVDA`. */
  fallbackText: string;
  /** Small round logo over the bottom-right corner, e.g. the token's issuer. */
  badgeSrc?: string | null;
  size?: AssetLogoSize;
  /**
   * Accessible name (for example the asset name) when nothing next to the logo names the asset.
   * Without it the logo is decorative (`alt=""`): every place that shows it today has the name
   * in adjacent text, and a second announcement would only repeat it.
   */
  label?: string;
  className?: string;
}

/**
 * A stock or token logo in a round avatar. Logos are the one place full brand color is allowed:
 * they are content, not decoration (design-system.md §2). Until the image loads, or when it
 * fails, the ticker's first letters sit on the monochrome surface, so the box never changes size.
 */
export function AssetLogo({
  src,
  fallbackText,
  badgeSrc,
  size = 'sm',
  label,
  className,
}: AssetLogoProps) {
  const s = SIZE[size];
  const url = httpsImageUrl(src);
  const badge = httpsImageUrl(badgeSrc);
  const named = label !== undefined && label.trim() !== '';

  return (
    <Avatar
      data-slot="asset-logo"
      {...(named ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn(s.box, 'overflow-visible', className)}
    >
      {url ? (
        <AvatarImage
          src={url}
          alt=""
          width={s.px}
          height={s.px}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          // Same CORS mode as the coin's texture request for the same URL: Chrome otherwise
          // reuses this no-CORS copy from its image cache and the texture load fails.
          crossOrigin={corsImageUrl(url) ? 'anonymous' : undefined}
          // Logos with transparent corners are drawn for light pages; a light disc keeps dark
          // marks visible on the black surface.
          className="bg-foreground"
        />
      ) : null}
      <AvatarFallback
        // Radix waits for the image before it shows the fallback; without one, show it at once.
        delayMs={url ? 600 : undefined}
        className={cn(
          'border border-border-strong bg-secondary font-mono font-semibold text-foreground',
          s.text,
        )}
      >
        {initials(fallbackText)}
      </AvatarFallback>
      {badge ? <Badge key={badge} src={badge} px={Math.round(s.px * 0.45)} box={s.badge} /> : null}
    </Avatar>
  );
}

/** The corner badge; it disappears when its image fails, so no broken-image icon shows. */
function Badge({ src, px, box }: { src: string; px: number; box: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <span
      data-slot="asset-logo-badge"
      className={cn(
        'absolute -right-0.5 -bottom-0.5 z-10 overflow-hidden rounded-full bg-foreground ring-2 ring-background',
        box,
      )}
    >
      <img
        src={src}
        alt=""
        width={px}
        height={px}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </span>
  );
}

/** First two letters or digits, uppercase: `S&P 500` → `SP`, `NVDAx` → `NV`. */
export function initials(text: string): string {
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2);
  return letters === '' ? '?' : letters.toUpperCase();
}

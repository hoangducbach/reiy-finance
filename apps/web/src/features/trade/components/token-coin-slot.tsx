'use client';

import { motion, useReducedMotion } from 'motion/react';
import { TokenCoin } from '@/components/three/token-coin';
import { cn } from '@/lib/utils';

/**
 * The chrome token coin in the trade views (`data-slot="token-coin"`). The 3D coin loads lazily;
 * until then, or without WebGL, its flat fallback holds the same box, so nothing shifts.
 *
 * Interactive in the confirmation (drag or arrow keys turn it). Decorative in the success state,
 * where it spins once and the symbol is already in the heading.
 *
 * A soft pool of cold light sits behind the coin, the focal point of the view. `glint` (the
 * success state) adds a lit floor under the coin and a specular glint on its lower edge, which
 * fade in once with the spin, or are simply there under reduced motion.
 */
export function TokenCoinSlot({
  symbol,
  imageUrl = null,
  interactive = false,
  spinOnMount = false,
  glint = false,
  className,
}: {
  symbol: string;
  /** The stock's logo for the coin faces; without a usable one the coin shows the ticker only. */
  imageUrl?: string | null;
  interactive?: boolean;
  spinOnMount?: boolean;
  /** Light the coin like a landed object: a floor of light and a glint (success state). */
  glint?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="token-coin"
      data-symbol={symbol}
      aria-hidden={interactive ? undefined : true}
      className={cn(
        'relative isolate flex size-24 items-center justify-center',
        !interactive && 'pointer-events-none',
        className,
      )}
    >
      <span
        aria-hidden="true"
        data-slot="token-coin-light"
        className="pointer-events-none absolute -inset-x-20 -inset-y-10 -z-10 bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--foreground)_14%,transparent),color-mix(in_oklab,var(--glow)_7%,transparent)_55%,transparent)]"
      />
      {glint ? <CoinGlint /> : null}
      <TokenCoin
        symbol={symbol}
        imageUrl={imageUrl}
        size="md"
        interactive={interactive}
        spinOnMount={spinOnMount}
      />
    </div>
  );
}

const FLOOR =
  'pointer-events-none absolute -bottom-5 left-1/2 h-8 w-56 -translate-x-1/2 bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--foreground)_30%,transparent),color-mix(in_oklab,var(--glow)_10%,transparent)_60%,transparent)]';
const GLINT_H =
  'absolute right-1 bottom-4 h-1 w-16 bg-[radial-gradient(closest-side,var(--foreground),transparent)]';
const GLINT_V =
  'absolute right-8 bottom-0 h-10 w-1 bg-[radial-gradient(closest-side,var(--foreground),transparent)]';

/**
 * The success glint: a lit floor under the coin (static) and a four-point specular star on its
 * lower right, the one animated layer here.
 */
function CoinGlint() {
  const reduceMotion = useReducedMotion() ?? false;
  const star = (
    <>
      <span className={GLINT_H} />
      <span className={GLINT_V} />
    </>
  );
  return (
    <>
      <span aria-hidden="true" data-slot="token-coin-floor" className={cn(FLOOR, '-z-10')} />
      {reduceMotion ? (
        <span
          aria-hidden="true"
          data-slot="token-coin-glint"
          data-motion="static"
          className="pointer-events-none absolute inset-0 z-10"
        >
          {star}
        </span>
      ) : (
        // Fades in as the spin settles: opacity and scale only (design-system.md §5).
        <motion.span
          aria-hidden="true"
          data-slot="token-coin-glint"
          data-motion="animated"
          className="pointer-events-none absolute inset-0 z-10"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.7, duration: 0.5, ease: 'easeOut' }}
        >
          {star}
        </motion.span>
      )}
    </>
  );
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { siSolana } from 'simple-icons';
import { AssetLogo } from '@/components/asset-logo';
import { GlassControl, TRANSLUCENT_PANEL } from '@/components/glass';
import { Marquee } from '@/components/ui/marquee';
import { useIssuerLogo } from '@/features/assets/hooks';
import { cn } from '@/lib/utils';
import {
  fetchLandingStocks,
  LANDING_ISSUERS,
  LANDING_STOCKS_STALE_MS,
  landingKeys,
  type LandingStock,
} from './api';
import { Eyebrow } from './eyebrow';
import { usePrefersReducedMotion } from './motion';

/** A glass pill: unblurred (dozens of them move), logo on the left, text on the right. */
const PILL = cn(
  TRANSLUCENT_PANEL,
  'flex h-12 shrink-0 items-center gap-3 rounded-full py-1.5 pr-5 pl-2 whitespace-nowrap',
);

/** The marquee stops while hovered, while something in it has focus, or when paused. */
const PAUSED_TRACK = '[&_.animate-marquee]:[animation-play-state:paused]';

type CloudStatus = 'loading' | 'ready' | 'fallback';

/**
 * `[ TOKENIZED ON SOLANA ]`: one slow marquee of glass pills with the largest tokenized stocks
 * (logos from CoinGecko through the BFF), the xStocks and Ondo issuers and the Solana network.
 * Logos are the only full color on the page (design-system.md §2). One list for assistive tech:
 * the marquee's repeated copy is hidden from it. Under reduced motion the pills sit still in a
 * wrapped grid; when the stocks cannot load, only the Solana and issuer pills show.
 */
export function LogoCloud() {
  const reduceMotion = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const query = useQuery({
    queryKey: landingKeys.stocks,
    queryFn: ({ signal }) => fetchLandingStocks({ signal }),
    staleTime: LANDING_STOCKS_STALE_MS,
  });
  const stocks = query.data ?? [];
  const status: CloudStatus = query.isPending
    ? 'loading'
    : stocks.length > 0
      ? 'ready'
      : 'fallback';
  const moving = status === 'ready' && !reduceMotion;

  return (
    <section
      aria-labelledby="logo-cloud-heading"
      aria-busy={status === 'loading'}
      className="py-14 md:py-20"
    >
      <div className="relative mx-auto flex min-h-11 w-full max-w-6xl items-center justify-center px-5 md:px-8">
        <Eyebrow as="h2" id="logo-cloud-heading">
          Tokenized on Solana
        </Eyebrow>
        {moving ? (
          <GlassControl className="absolute right-5 md:right-8">
            <button
              type="button"
              aria-pressed={paused}
              aria-label="Pause logos"
              onClick={() => setPaused((value) => !value)}
              className="flex size-11 items-center justify-center text-foreground outline-none"
            >
              {paused ? (
                <Play aria-hidden="true" className="size-4" />
              ) : (
                <Pause aria-hidden="true" className="size-4" />
              )}
            </button>
          </GlassControl>
        ) : null}
      </div>
      <div className="mt-6 md:mt-8">
        {status === 'loading' ? <PillSkeletons /> : null}
        {status === 'fallback' ? (
          <StaticPills>
            <BasePills />
          </StaticPills>
        ) : null}
        {status === 'ready' && reduceMotion ? (
          <StaticPills>
            <AllPills stocks={stocks} />
          </StaticPills>
        ) : null}
        {moving ? (
          <MovingPills paused={paused}>
            <AllPills stocks={stocks} />
          </MovingPills>
        ) : null}
      </div>
    </section>
  );
}

function StaticPills({ children }: { children: ReactNode }) {
  return (
    <ul className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-3 px-5 md:px-8">
      {children}
    </ul>
  );
}

/**
 * The Magic UI marquee with two copies of the list. The second copy only fills the loop, so it
 * is hidden from assistive tech and made inert after it mounts.
 */
function MovingPills({ paused, children }: { paused: boolean; children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const copies = trackRef.current?.firstElementChild?.children;
    if (!copies) return;
    Array.from(copies)
      .slice(1)
      .forEach((copy) => {
        copy.setAttribute('aria-hidden', 'true');
        copy.setAttribute('inert', '');
      });
  });

  return (
    <div
      ref={trackRef}
      data-testid="logo-marquee"
      data-paused={paused}
      className={cn(
        // Edge fades, so pills slide in and out of the light instead of being cut.
        'mask-[linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]',
        'focus-within:[&_.animate-marquee]:[animation-play-state:paused]',
        paused && PAUSED_TRACK,
      )}
    >
      <Marquee pauseOnHover repeat={2} className="p-0 py-1 [--duration:64s] [--gap:0.75rem]">
        <ul className="flex shrink-0 gap-(--gap)">{children}</ul>
      </Marquee>
    </div>
  );
}

function AllPills({ stocks }: { stocks: LandingStock[] }) {
  const half = Math.ceil(stocks.length / 2);
  const [xstocks, ondo] = LANDING_ISSUERS;
  return (
    <>
      <SolanaPill />
      <IssuerPill id={xstocks.id} name={xstocks.name} />
      {stocks.slice(0, half).map((stock) => (
        <StockPill key={stock.id} stock={stock} />
      ))}
      <IssuerPill id={ondo.id} name={ondo.name} />
      {stocks.slice(half).map((stock) => (
        <StockPill key={stock.id} stock={stock} />
      ))}
    </>
  );
}

function BasePills() {
  return (
    <>
      <SolanaPill />
      {LANDING_ISSUERS.map((issuer) => (
        <IssuerPill key={issuer.id} id={issuer.id} name={issuer.name} />
      ))}
    </>
  );
}

function PillText({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex flex-col leading-tight">
      <span className="max-w-[12rem] truncate text-sm font-medium text-foreground">{title}</span>
      <span className="font-mono text-[0.6875rem] tracking-[0.12em] text-muted-foreground uppercase">
        {detail}
      </span>
    </span>
  );
}

function StockPill({ stock }: { stock: LandingStock }) {
  return (
    <li className={PILL} data-kind="stock">
      <AssetLogo src={stock.image} fallbackText={stock.symbol} size="sm" />
      <PillText title={stock.name} detail={stock.symbol} />
    </li>
  );
}

function IssuerPill({ id, name }: { id: string; name: string }) {
  const logo = useIssuerLogo(id);
  return (
    <li className={PILL} data-kind="issuer">
      <AssetLogo src={logo} fallbackText={name} size="sm" />
      <PillText title={name} detail="Issuer" />
    </li>
  );
}

function SolanaPill() {
  return (
    <li className={PILL} data-kind="network">
      <span className="flex size-8 items-center justify-center rounded-full bg-background ring-1 ring-foreground/15">
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          className="size-4"
          // The official mark in its brand color: logos are the one full-color content.
          fill={`#${siSolana.hex}`}
        >
          <path d={siSolana.path} />
        </svg>
      </span>
      <PillText title="Solana" detail="Network" />
    </li>
  );
}

function PillSkeletons() {
  return (
    <div
      aria-hidden="true"
      data-testid="logo-skeleton"
      className="mx-auto flex w-full max-w-6xl justify-center gap-3 overflow-hidden px-5 md:px-8"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="h-12 w-40 shrink-0 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

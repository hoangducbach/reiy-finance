import { ArrowRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Suspense } from 'react';
import { HeroCta } from '@/components/landing/hero-cta';
import { HeroFlip } from '@/components/landing/hero-flip';
import { COMMANDS_ANCHOR_ID } from '@/components/landing/scroll-to-commands';
import { LandingSmoothScroll } from '@/components/landing/smooth-scroll';
import { SectionLabel } from '@/components/section-label';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { HeroAtmosphere } from '@/components/three/hero-atmosphere';
import { HeroWordmark } from '@/components/three/hero-wordmark';
import { CommandFeed } from '@/features/commands/components/command-feed';
import { FeedSkeleton } from '@/features/commands/components/command-list';

// Below the fold: server-rendered, but their client code loads in separate chunks so the first
// load of "/" stays close to the feed's own weight.
const LogoCloud = dynamic(() => import('@/components/landing/logo-cloud').then((m) => m.LogoCloud));
const WhyReiy = dynamic(() => import('@/components/landing/why-reiy').then((m) => m.WhyReiy));
const DecodeSection = dynamic(() =>
  import('@/components/landing/decode-section').then((m) => m.DecodeSection),
);
const HowItWorks = dynamic(() =>
  import('@/components/landing/how-it-works').then((m) => m.HowItWorks),
);
const FinalCta = dynamic(() => import('@/components/landing/final-cta').then((m) => m.FinalCta));

/**
 * Landing: the chrome hero, the stocks on Solana, the live Command Feed (users act from here),
 * then why, the safety decode, how it works and a closing call to action (design-system.md §7,
 * "Landing"). Static shell on the server; each interactive part is a client island.
 */
export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-background font-sans">
      <SiteHeader />
      <main className="flex-1">
        <section data-snap-section="" className="relative isolate overflow-hidden">
          <HeroAtmosphere />
          {/* The header is fixed and transparent here, so the hero starts under it (pt-16 = its height). */}
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-5 pt-26 text-center md:px-8 md:pt-32">
            <SectionLabel className="md:hidden">Tokenized US stocks on Solana</SectionLabel>
            {/* Fixed height: the 2D chrome text and the 3D canvas share the box, no layout shift. */}
            <HeroWordmark className="mt-2 h-36 w-full sm:h-48 md:mt-0 md:h-64" />
            <h1 className="mt-4 max-w-[18ch] text-4xl leading-[1.05] font-light tracking-[-0.04em] text-balance text-foreground md:mt-6 md:text-6xl">
              What to do with US stocks on Solana, right now.
            </h1>
            <HeroFlip className="mt-5 md:mt-6" />
            <HeroCta className="mt-8 md:mt-10" />
          </div>
        </section>

        <LogoCloud />

        {/* The Command Feed: the landing's working preview of the deck. Focus lands here from
            the "See commands" and "Start with $10" links. */}
        <div
          id={COMMANDS_ANCHOR_ID}
          data-snap-section=""
          tabIndex={-1}
          className="mx-auto w-full max-w-3xl scroll-mt-16 px-5 pb-8 outline-none md:px-8"
        >
          {/* The feed reads the URL (asset sheet), which needs a Suspense boundary. */}
          <Suspense fallback={<FeedFallback />}>
            <CommandFeed />
          </Suspense>
          <div className="mt-6 flex justify-end">
            <Link
              href="/app"
              className="group inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Open the full deck
              <ArrowRight
                aria-hidden="true"
                className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
              />
            </Link>
          </div>
        </div>

        {/* Scroll settles on these when it stops near one (LandingSmoothScroll). */}
        <div data-snap-section="">
          <WhyReiy />
        </div>
        <div data-snap-section="">
          <DecodeSection />
        </div>
        <div data-snap-section="">
          <HowItWorks />
        </div>
        <div data-snap-section="">
          <FinalCta />
        </div>
      </main>
      <SiteFooter />
      <LandingSmoothScroll />
    </div>
  );
}

function FeedFallback() {
  return (
    <div className="mt-[6.25rem] md:mt-[7.5rem]">
      <FeedSkeleton />
    </div>
  );
}

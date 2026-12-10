import { Suspense } from 'react';
import { SectionLabel } from '@/components/section-label';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { HeroAtmosphere } from '@/components/three/hero-atmosphere';
import { HeroWordmark } from '@/components/three/hero-wordmark';
import { CommandFeed } from '@/features/commands/components/command-feed';
import { FeedSkeleton } from '@/features/commands/components/command-list';

/** Home: the Command Feed (spec §8). Static shell on the server; the feed is a client island. */
export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-background font-sans">
      <SiteHeader />
      <main className="flex-1">
        <section className="relative isolate overflow-hidden">
          <HeroAtmosphere />
          {/* The header is fixed and transparent here, so the hero starts under it (pt-16 = its height). */}
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-5 pt-26 text-center md:px-8 md:pt-32">
            <SectionLabel className="md:hidden">Tokenized US stocks on Solana</SectionLabel>
            {/* Fixed height: the 2D chrome text and the 3D canvas share the box, no layout shift. */}
            <HeroWordmark className="mt-2 h-36 w-full sm:h-48 md:mt-0 md:h-64" />
            <h1 className="mt-4 max-w-[18ch] text-4xl leading-[1.05] font-light tracking-[-0.04em] text-balance text-foreground md:mt-6 md:text-6xl">
              What to do with US stocks on Solana, right now.
            </h1>
          </div>
        </section>
        <div className="mx-auto w-full max-w-3xl px-5 pb-24 md:px-8">
          {/* The feed reads the URL (asset sheet), which needs a Suspense boundary. */}
          <Suspense fallback={<FeedFallback />}>
            <CommandFeed />
          </Suspense>
        </div>
      </main>
      <SiteFooter />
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

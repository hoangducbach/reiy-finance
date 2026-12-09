import { Suspense } from 'react';
import { SectionLabel } from '@/components/section-label';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { CommandFeed } from '@/features/commands/components/command-feed';
import { FeedSkeleton } from '@/features/commands/components/command-list';
import { WalletSessionProvider } from '@/features/wallet/wallet-session';

/** Home: the Command Feed (spec §8). Static shell on the server; the feed is a client island. */
export default function Home() {
  return (
    <WalletSessionProvider>
      <div className="flex min-h-dvh flex-col bg-background font-sans">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 pt-12 pb-24 md:px-8 md:pt-24">
          <SectionLabel className="mb-5 md:hidden">Tokenized US stocks on Solana</SectionLabel>
          <h1 className="max-w-[18ch] text-4xl leading-[1.05] font-light tracking-[-0.04em] text-balance text-foreground md:text-6xl">
            What to do with US stocks on Solana, right now.
          </h1>
          {/* The feed reads the URL (asset sheet), which needs a Suspense boundary. */}
          <Suspense fallback={<FeedFallback />}>
            <CommandFeed />
          </Suspense>
        </main>
        <SiteFooter />
      </div>
    </WalletSessionProvider>
  );
}

function FeedFallback() {
  return (
    <div className="mt-[6.25rem] md:mt-[7.5rem]">
      <FeedSkeleton />
    </div>
  );
}

import Link from 'next/link';
import { WalletButton } from '@/features/wallet/components/wallet-button';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-border/70 bg-background/85 backdrop-blur-xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/55">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-5 md:px-8">
        <div className="flex min-w-0 items-baseline gap-4">
          <Link
            href="/"
            className="rounded-sm font-mono text-sm font-medium tracking-[0.32em] text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            REIY
          </Link>
          <span className="hidden truncate font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase md:inline">
            [ Tokenized US stocks on Solana ]
          </span>
        </div>
        <WalletButton />
      </div>
    </header>
  );
}

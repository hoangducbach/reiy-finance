import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { CoinGeckoAttribution } from './coingecko-attribution';

const FOCUS =
  'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const LINK = cn(
  'inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors duration-200 hover:text-foreground md:min-h-8',
  FOCUS,
);

interface FooterLink {
  href: string;
  label: string;
  external?: boolean;
}

const COLUMNS: readonly { title: string; links: readonly FooterLink[] }[] = [
  {
    title: 'Product',
    links: [
      { href: '/app', label: 'Command Deck' },
      { href: '/app?view=markets', label: 'Markets' },
      { href: '/app?view=globe', label: 'Globe' },
    ],
  },
  {
    title: 'Built on',
    links: [
      { href: 'https://solana.com', label: 'Solana', external: true },
      { href: 'https://jup.ag', label: 'Jupiter', external: true },
      { href: 'https://www.coingecko.com/en/api', label: 'CoinGecko API', external: true },
    ],
  },
];

/**
 * The site footer on every page: the mark and a one-line overview, two link columns, then the
 * legal line with the CoinGecko attribution (AGENTS.md invariant 6: shown once, here).
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid w-full max-w-5xl gap-10 px-5 pt-14 pb-10 md:grid-cols-[1.4fr_1fr_1fr] md:gap-8 md:px-8">
        <div className="flex flex-col gap-4">
          <Link href="/" className={cn('flex w-fit items-center gap-3', FOCUS)}>
            {/* The mark on its own black tile, bordered so it reads on the dark footer. */}
            <Image
              src="/brands/dark/logo.svg"
              alt=""
              width={40}
              height={40}
              className="size-10 rounded-lg border border-border"
              unoptimized
            />
            <span className="text-base font-medium tracking-[-0.01em] text-foreground">
              Reiy Finance
            </span>
          </Link>
          <p className="max-w-[38ch] text-sm leading-relaxed text-muted-foreground">
            Clear buy and sell commands for tokenized US stocks on Solana. Every trade is
            safety-checked before you sign and gasless from USDC.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="font-mono text-xs tracking-[0.16em] text-foreground uppercase">
              {column.title}
            </h2>
            <ul className="mt-3 flex flex-col">
              {column.links.map((link) => (
                <li key={link.href}>
                  {link.external ? (
                    <a href={link.href} target="_blank" rel="noopener noreferrer" className={LINK}>
                      {link.label}
                    </a>
                  ) : (
                    <Link href={link.href} className={LINK}>
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-5 py-6 md:flex-row md:items-center md:justify-between md:px-8">
          <p className="text-xs text-muted-foreground">
            © 2026 Reiy Finance. Not investment advice. Not available to US persons.
          </p>
          <CoinGeckoAttribution />
        </div>
      </div>
    </footer>
  );
}

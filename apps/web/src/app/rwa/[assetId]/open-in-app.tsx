'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Sends a person who opened a shared link on to the asset in the Command Deck. Crawlers do not
 * run scripts, so they keep this page and its metadata; the visible link covers browsers without
 * JavaScript.
 */
export function OpenInApp({
  href,
  title,
  symbol,
}: {
  href: string;
  title: string;
  symbol: string | null;
}) {
  const router = useRouter();
  useEffect(() => {
    router.replace(href);
  }, [href, router]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-5 text-center">
      <Image
        src="/brands/dark/icon.svg"
        alt=""
        width={48}
        height={48}
        className="size-12"
        unoptimized
      />
      <h1 className="text-3xl font-light tracking-[-0.03em] text-balance text-foreground">
        {title}
      </h1>
      {symbol ? <p className="font-mono text-sm text-muted-foreground">{symbol}</p> : null}
      <Link
        href={href}
        className="inline-flex h-12 items-center rounded-full border border-border-strong px-6 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Open in Reiy
      </Link>
    </main>
  );
}

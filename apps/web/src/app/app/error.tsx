'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/** The deck failed to render. Generic on purpose; details go to the console for developers. */
export default function DeckError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-5 bg-background px-6 md:px-16">
      <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
        [ Command Deck ]
      </p>
      <h1 className="text-3xl font-light tracking-[-0.03em] text-foreground md:text-5xl">
        Something went wrong.
      </h1>
      <p className="text-muted-foreground">The deck could not load. Your funds are not affected.</p>
      <div className="flex gap-3">
        <Button
          onClick={reset}
          className="h-11 cursor-pointer rounded-full px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Try again
        </Button>
        <Button
          asChild
          variant="outline"
          className="h-11 rounded-full px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Link href="/">Home</Link>
        </Button>
      </div>
    </main>
  );
}

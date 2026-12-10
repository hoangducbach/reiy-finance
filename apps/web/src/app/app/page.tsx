import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CommandDeck } from '@/features/deck/components/command-deck';
import { DeckFallback } from './deck-fallback';

export const metadata: Metadata = {
  title: 'Command Deck — Reiy',
  description:
    'What to do with tokenized US stocks on Solana right now: live commands, markets and your wallet.',
};

/** The Command Deck. A client island; it reads the URL (`?view=`, the asset sheet), hence Suspense. */
export default function DeckPage() {
  return (
    <Suspense fallback={<DeckFallback />}>
      <CommandDeck />
    </Suspense>
  );
}

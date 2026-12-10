'use client';

/**
 * Globe mode of the Command Deck (`/app?view=globe`): tokenized stocks pinned at their company
 * headquarters on a dotted 3D globe, with an equivalent accessible list. The deck loads this
 * module lazily, so three/R3F stay out of the deck's first load.
 *
 * Placeholder until the globe lands; the export name and props are the contract.
 */
export interface GlobeViewProps {
  /** Opens the trade or asset sheet for a CoinGecko RWA asset id. */
  onSelectAsset?: (assetId: string) => void;
}

export function GlobeView(_props: GlobeViewProps) {
  return (
    <section aria-label="Globe" className="flex min-h-96 items-center justify-center">
      <p className="text-sm text-muted-foreground">The globe is coming soon.</p>
    </section>
  );
}

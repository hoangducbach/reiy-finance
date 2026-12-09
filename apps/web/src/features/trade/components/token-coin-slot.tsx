import { cn } from '@/lib/utils';

/**
 * Mount point for the 3D chrome coin (`data-slot="token-coin"`). Until the 3D layer mounts there,
 * it shows a flat chrome disc with the symbol. The slot keeps its size either way, so swapping in
 * the canvas shifts nothing. Decorative: the symbol is already in the dialog title.
 */
export function TokenCoinSlot({ symbol, className }: { symbol: string; className?: string }) {
  return (
    <div
      data-slot="token-coin"
      data-symbol={symbol}
      aria-hidden="true"
      className={cn('pointer-events-none flex size-20 items-center justify-center', className)}
    >
      <div className="flex size-16 items-center justify-center rounded-full bg-linear-to-b from-foreground via-muted-foreground to-border-strong shadow-xl ring-1 shadow-foreground/10 ring-foreground/25">
        <span className="font-mono text-[11px] font-medium tracking-[0.08em] text-primary-foreground">
          {symbol.slice(0, 5)}
        </span>
      </div>
    </div>
  );
}

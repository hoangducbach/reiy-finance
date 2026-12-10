import { TokenCoin } from '@/components/three/token-coin';
import { cn } from '@/lib/utils';

/**
 * The chrome token coin in the trade views (`data-slot="token-coin"`). The 3D coin loads lazily;
 * until then, or without WebGL, its flat fallback holds the same box, so nothing shifts.
 *
 * Interactive in the confirmation (drag or arrow keys turn it). Decorative in the success state,
 * where it spins once and the symbol is already in the heading.
 */
export function TokenCoinSlot({
  symbol,
  imageUrl = null,
  interactive = false,
  spinOnMount = false,
  className,
}: {
  symbol: string;
  /** The stock's logo for the coin faces; without a usable one the coin shows the ticker only. */
  imageUrl?: string | null;
  interactive?: boolean;
  spinOnMount?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="token-coin"
      data-symbol={symbol}
      aria-hidden={interactive ? undefined : true}
      className={cn(
        'flex size-24 items-center justify-center',
        !interactive && 'pointer-events-none',
        className,
      )}
    >
      <TokenCoin
        symbol={symbol}
        imageUrl={imageUrl}
        size="md"
        interactive={interactive}
        spinOnMount={spinOnMount}
      />
    </div>
  );
}

'use client';

import { AssetLogo, type AssetLogoSize } from '@/components/asset-logo';
import { useIssuerLogo } from '../hooks';

export interface AssetTokenLogoProps {
  /** The stock's logo (`Command.assetImage`, the asset detail's `image`). */
  assetImage: string | null | undefined;
  /** Ticker or token symbol for the letter fallback. */
  fallbackText: string;
  /** CoinGecko issuer id of the token; its logo becomes the corner badge. */
  issuerId?: string | null;
  size?: AssetLogoSize;
  /** See {@link AssetLogo}: omit when the name is already in adjacent text. */
  label?: string;
  className?: string;
}

/** A stock logo with the token issuer's logo (xStocks, Ondo, ...) as a corner badge. */
export function AssetTokenLogo({ issuerId, assetImage, ...props }: AssetTokenLogoProps) {
  const issuerLogo = useIssuerLogo(issuerId);
  return <AssetLogo src={assetImage} badgeSrc={issuerLogo} {...props} />;
}

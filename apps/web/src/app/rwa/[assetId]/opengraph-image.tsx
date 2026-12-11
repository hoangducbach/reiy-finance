import { getServerDeps } from '@/server/deps';
import { loadSharedAsset } from '@/server/share/asset';
import { ogCard, OG_SIZE } from '@/server/share/og-card';

export const alt = 'Buy a US stock on Solana with Reiy Finance';
export const size = OG_SIZE;
export const contentType = 'image/png';

/** The card of a shared stock link. The mint is a query parameter, so it names the stock only. */
export default async function SharedAssetImage({
  params,
}: {
  params: Promise<{ assetId: string }>;
}) {
  const { assetId } = await params;
  let name: string | null = null;
  try {
    name = (await loadSharedAsset(getServerDeps().coingecko, assetId, null))?.name ?? null;
  } catch {
    // A config error still gets a card: the generic one.
  }
  return ogCard({
    eyebrow: 'REIY FINANCE',
    headline: name ? `Buy ${name} on Solana.` : 'Buy US stocks on Solana.',
    footnote: 'Token-2022 checked before you sign. Gasless from USDC.',
  });
}

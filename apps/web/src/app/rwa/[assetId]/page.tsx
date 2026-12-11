import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerDeps } from '@/server/deps';
import { appAssetHref, loadSharedAsset, type SharedAsset } from '@/server/share/asset';
import { OpenInApp } from './open-in-app';

export const dynamic = 'force-dynamic';

const ASSET_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

interface Props {
  params: Promise<{ assetId: string }>;
  searchParams: Promise<{ mint?: string | string[] }>;
}

async function load({ params, searchParams }: Props) {
  const { assetId } = await params;
  const { mint } = await searchParams;
  let shared: SharedAsset | null = null;
  try {
    shared = await loadSharedAsset(
      getServerDeps().coingecko,
      assetId,
      typeof mint === 'string' ? mint : null,
    );
  } catch {
    // Without server config the page still opens the app; it only loses the asset name.
  }
  return { assetId, shared };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { shared } = await load(props);
  const title = shared ? `Buy ${shared.name} on Solana` : 'Buy US stocks on Solana';
  const description = shared
    ? `${shared.symbol} on Reiy: the Token-2022 mint is checked before you sign, and trades are gasless from USDC.`
    : 'Reiy: the Token-2022 mint is checked before you sign, and trades are gasless from USDC.';
  return {
    title,
    description,
    // A page's openGraph replaces the layout's whole object, so the site fields are repeated.
    openGraph: { type: 'website', siteName: 'Reiy Finance', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/**
 * The website URL of a shared stock (`/rwa/{assetId}?mint=`). `actions.json` maps it to the
 * Actions API, so Blink clients on X unfurl it into a buy Blink. Link previews (Telegram, X
 * without a Blink wallet) read this page's metadata; people are sent on to the asset in the app.
 */
export default async function SharedAssetPage(props: Props) {
  const { assetId, shared } = await load(props);
  if (!ASSET_ID.test(assetId)) notFound();
  return (
    <OpenInApp
      href={appAssetHref(assetId, shared?.mint ?? null)}
      title={shared ? `Buy ${shared.name} on Solana` : 'Buy US stocks on Solana'}
      symbol={shared?.symbol ?? null}
    />
  );
}

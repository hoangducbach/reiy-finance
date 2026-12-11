/**
 * Share links for a listed stock token. The shared URL is the website path that `actions.json`
 * maps to the Actions API (`/rwa/{assetId}?mint=`): X with a Blink-aware wallet unfurls it into a
 * Blink, and everyone else lands on a page that opens the asset in Reiy.
 */

export interface ShareTarget {
  assetId: string;
  mint: string;
  assetName: string;
  /** Display symbol, e.g. `NVDAx`. */
  symbol: string;
}

/** `https://reiy.finance/rwa/nvidia?mint=...` for the given origin. */
export function shareUrl(origin: string, { assetId, mint }: Pick<ShareTarget, 'assetId' | 'mint'>) {
  const url = new URL(`/rwa/${encodeURIComponent(assetId)}`, origin);
  url.searchParams.set('mint', mint);
  return url.toString();
}

/** The post text: a command's own sentence when there is one, else a plain buy line. */
export function shareText(target: ShareTarget, commandTitle?: string): string {
  return commandTitle
    ? `${commandTitle} on Reiy`
    : `Buy ${target.assetName} on Solana through ${target.symbol} on Reiy`;
}

export function xShareUrl(text: string, url: string): string {
  const query = new URLSearchParams({ text, url });
  return `https://x.com/intent/tweet?${query.toString()}`;
}

export function telegramShareUrl(text: string, url: string): string {
  const query = new URLSearchParams({ url, text });
  return `https://t.me/share/url?${query.toString()}`;
}

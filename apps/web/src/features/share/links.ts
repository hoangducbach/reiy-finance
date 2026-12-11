import type { Command } from '@reiy/core';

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

/** A command being shared: its sentence and whether it suggests a buy. */
export interface SharedCommand {
  title: string;
  type: Command['type'];
}

/**
 * The post text. A buy command keeps its sentence; a gap or safety alert states a fact, so it
 * invites people to look rather than to buy. Without a command it is a plain buy line.
 */
export function shareText(target: ShareTarget, command?: SharedCommand): string {
  if (!command) return `Buy ${target.assetName} on Solana through ${target.symbol} — via Reiy`;
  return command.type === 'buy_below_reference'
    ? `${command.title} — via Reiy`
    : `${command.title} — see it on Reiy`;
}

/** Take-profit commands come from the viewer's own PnL: private, and a sell, not a buy Blink. */
export function isShareableCommand(type: Command['type']): boolean {
  return type !== 'take_profit';
}

export function xShareUrl(text: string, url: string): string {
  const query = new URLSearchParams({ text, url });
  return `https://x.com/intent/tweet?${query.toString()}`;
}

export function telegramShareUrl(text: string, url: string): string {
  const query = new URLSearchParams({ url, text });
  return `https://t.me/share/url?${query.toString()}`;
}

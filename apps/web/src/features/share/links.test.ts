import { describe, expect, it } from 'vitest';
import { isShareableCommand, shareText, shareUrl, telegramShareUrl, xShareUrl } from './links';

const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const target = { assetId: 'nvidia', mint: NVDAX, assetName: 'NVIDIA', symbol: 'NVDAx' };

describe('share links', () => {
  it('shares the website path that actions.json maps to the Blink', () => {
    expect(shareUrl('https://reiy.finance', target)).toBe(
      `https://reiy.finance/rwa/nvidia?mint=${NVDAX}`,
    );
  });

  it('keeps a buy sentence and turns gaps and alerts into an invitation to look', () => {
    expect(
      shareText(target, {
        title: 'Buy NVIDIA 1.2% below the NYSE close of Dec 10',
        type: 'buy_below_reference',
      }),
    ).toBe('Buy NVIDIA 1.2% below the NYSE close of Dec 10 — via Reiy');
    expect(
      shareText(target, {
        title: 'NVIDIA trades 11.0% above its last NYSE close while the market is closed',
        type: 'off_hours_gap',
      }),
    ).toBe(
      'NVIDIA trades 11.0% above its last NYSE close while the market is closed — see it on Reiy',
    );
    expect(shareText(target)).toBe('Buy NVIDIA on Solana through NVDAx — via Reiy');
  });

  it('never shares take-profit commands', () => {
    expect(isShareableCommand('take_profit')).toBe(false);
    expect(isShareableCommand('buy_below_reference')).toBe(true);
    expect(isShareableCommand('off_hours_gap')).toBe(true);
    expect(isShareableCommand('safety_alert')).toBe(true);
  });

  it('builds X and Telegram share intents with encoded text and URL', () => {
    const url = shareUrl('https://reiy.finance', target);
    const x = new URL(xShareUrl('Buy & hold', url));
    expect(x.origin + x.pathname).toBe('https://x.com/intent/tweet');
    expect(x.searchParams.get('text')).toBe('Buy & hold');
    expect(x.searchParams.get('url')).toBe(url);
    const tg = new URL(telegramShareUrl('Buy & hold', url));
    expect(tg.origin + tg.pathname).toBe('https://t.me/share/url');
    expect(tg.searchParams.get('url')).toBe(url);
    expect(tg.searchParams.get('text')).toBe('Buy & hold');
  });
});

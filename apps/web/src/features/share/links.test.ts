import { describe, expect, it } from 'vitest';
import { shareText, shareUrl, telegramShareUrl, xShareUrl } from './links';

const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const target = { assetId: 'nvidia', mint: NVDAX, assetName: 'NVIDIA', symbol: 'NVDAx' };

describe('share links', () => {
  it('shares the website path that actions.json maps to the Blink', () => {
    expect(shareUrl('https://reiy.finance', target)).toBe(
      `https://reiy.finance/rwa/nvidia?mint=${NVDAX}`,
    );
  });

  it('uses the command sentence when sharing a command', () => {
    expect(shareText(target, 'Buy NVIDIA 1.2% below the NYSE close of Dec 10')).toBe(
      'Buy NVIDIA 1.2% below the NYSE close of Dec 10 on Reiy',
    );
    expect(shareText(target)).toBe('Buy NVIDIA on Solana through NVDAx on Reiy');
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

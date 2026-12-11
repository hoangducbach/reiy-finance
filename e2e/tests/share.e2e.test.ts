import { describe, expect, it } from 'vitest';
import { bff } from '../support/client';
import { RWA, XSTOCK_MINT } from '../support/fixtures';

/** The website URL a shared stock uses: actions.json maps `/rwa/*` to the Actions API. */
const SHARE_PATH = `/rwa/${RWA.xstock}?mint=${XSTOCK_MINT}`;

function metaContent(html: string, property: string): string | null {
  const match = new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`).exec(html);
  return match?.[1] ?? null;
}

describe('shared stock page /rwa/{assetId}', () => {
  it('serves link-preview metadata for the stock and its own image', async () => {
    const response = await bff(SHARE_PATH);
    expect(response.status, response.text).toBe(200);
    expect(metaContent(response.text, 'og:title')).toBe('Buy NVIDIA on Solana');
    expect(metaContent(response.text, 'twitter:card')).toBe('summary_large_image');
    expect(metaContent(response.text, 'og:site_name')).toBe('Reiy Finance');
    const image = metaContent(response.text, 'og:image');
    expect(image).toContain(`/rwa/${RWA.xstock}/opengraph-image`);
  });

  it('links people on to the asset sheet in the Command Deck', async () => {
    const response = await bff(SHARE_PATH);
    expect(response.text).toContain(`/app?asset=${RWA.xstock}&amp;mint=${XSTOCK_MINT}`);
  });

  it('renders the per-stock social card as a PNG', async () => {
    const response = await bff(`/rwa/${RWA.xstock}/opengraph-image`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
  });

  it('answers 404 for a malformed asset id', async () => {
    const response = await bff('/rwa/Not_An_Id');
    expect(response.status).toBe(404);
  });
});

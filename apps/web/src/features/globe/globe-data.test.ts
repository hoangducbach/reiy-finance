import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import type { ScreenerRow } from './api';
import { buildGlobeAssets } from './globe-data';
import { HQ_LOCATIONS } from './hq-locations';

const LOGO = 'https://coin-images.coingecko.com/coins/images/1/large/nvda.png';

const ROWS: ScreenerRow[] = [
  {
    id: 'nvidia',
    name: 'Nvidia',
    symbol: 'nvda',
    image: LOGO,
    tokenized_market_data: { current_price: 181.4, price_change_percentage_24h: 1.25 },
  },
  { id: 'tesla', name: 'Tesla', symbol: 'tsla', image: 'http://insecure.example/t.png' },
];

describe('buildGlobeAssets', () => {
  it('lists every located asset west to east, with names only when prices are missing', () => {
    const assets = buildGlobeAssets(undefined, []);
    expect(assets).toHaveLength(HQ_LOCATIONS.length);
    const longitudes = assets.map((asset) => asset.location!.lng);
    expect(longitudes).toEqual([...longitudes].sort((a, b) => a - b));
    expect(assets.every((asset) => asset.priceUsd === null && asset.safety === 'unknown')).toBe(
      true,
    );
  });

  it('takes prices, 24h change and https logos from the screener', () => {
    const nvidia = buildGlobeAssets(ROWS, []).find((asset) => asset.id === 'nvidia')!;
    expect(nvidia).toMatchObject({
      name: 'NVIDIA',
      ticker: 'NVDA',
      image: LOGO,
      priceUsd: 181.4,
      change24hPct: 1.25,
      premiumPct: null,
      hasCommand: false,
    });
    const tesla = buildGlobeAssets(ROWS, []).find((asset) => asset.id === 'tesla')!;
    expect(tesla.image).toBeNull();
  });

  it('prefers the live command price and premium, and names its tokens', () => {
    const command = makeCommand({
      assetId: 'nvidia',
      token: {
        mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
        symbol: 'NVDAx',
        issuerId: null,
      },
      metrics: {
        priceUsd: 179.5,
        referenceCloseUsd: 181.25,
        referenceDate: '2026-12-08',
        premiumPct: -0.97,
        reserveUsd: 1_000_000,
        session: 'CLOSED',
      },
    });
    const nvidia = buildGlobeAssets(ROWS, [command]).find((asset) => asset.id === 'nvidia')!;
    expect(nvidia).toMatchObject({
      priceUsd: 179.5,
      premiumPct: -0.97,
      hasCommand: true,
      safety: 'ok',
      tokens: [{ symbol: 'NVDAx', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh' }],
    });
  });

  it('reads vs close, price and safety from the watchlist for assets without a command', () => {
    const watched = (assetId: string, tradable: boolean) => ({
      assetId,
      assetName: assetId,
      ticker: assetId.toUpperCase(),
      assetImage: null,
      reference: { closeUsd: 180, date: '2026-12-08' },
      displayMint: tradable ? `${assetId}-mint` : null,
      tokens: [
        {
          mint: `${assetId}-mint`,
          symbol: `${assetId}x`,
          issuerId: null,
          priceUsd: 181.8,
          reserveUsd: 1_000_000,
          premiumPct: 1,
          safety: {
            tradable,
            blockedReason: tradable ? null : 'MINT_PAUSED_BY_ISSUER',
            isPaused: !tradable,
            inMultiplierTransitionWindow: false,
            isToken2022: true,
            permanentDelegate: null,
            transferHookProgramId: null,
          },
        },
      ],
    });
    const assets = buildGlobeAssets(ROWS, [], HQ_LOCATIONS, [
      watched('nvidia', true),
      watched('tesla', false),
    ]);
    expect(assets.find((asset) => asset.id === 'nvidia')).toMatchObject({
      priceUsd: 181.8,
      premiumPct: 1,
      safety: 'ok',
      hasCommand: false,
    });
    expect(assets.find((asset) => asset.id === 'tesla')?.safety).toBe('alert');
  });

  it('marks safety alerts', () => {
    const alert = makeCommand({ assetId: 'tesla', type: 'safety_alert', severity: 'warning' });
    const tesla = buildGlobeAssets(ROWS, [alert]).find((asset) => asset.id === 'tesla')!;
    expect(tesla.safety).toBe('alert');
  });

  it('lists assets the feed names without a known location, after the pins', () => {
    const command = makeCommand({ assetId: 'reiy-demo', assetName: 'Reiy Demo Stock (devnet)' });
    const assets = buildGlobeAssets(ROWS, [command]);
    const last = assets.at(-1)!;
    expect(last).toMatchObject({
      id: 'reiy-demo',
      name: 'Reiy Demo Stock (devnet)',
      location: null,
    });
    expect(last.ticker).toBe('SPYX');
  });
});

import type { RwaDetail } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { describe, expect, it, vi } from 'vitest';
import { appAssetHref, loadSharedAsset } from './asset';

const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const OTHER = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const detail = {
  id: 'nvidia',
  name: 'NVIDIA',
  symbol: 'nvda',
  tokens: [
    {
      symbol: 'nvdax',
      issuer_details: { id: 'xstocks-ecosystem' },
      platforms: { solana: { contract_address: NVDAX } },
    },
  ],
} as unknown as RwaDetail;

function client(result: RwaDetail | Error) {
  return {
    rwaDetail: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  };
}

describe('loadSharedAsset', () => {
  it('names the asset and the shared token', async () => {
    expect(await loadSharedAsset(client(detail), 'nvidia', NVDAX)).toEqual({
      assetId: 'nvidia',
      name: 'NVIDIA',
      symbol: 'NVDAx',
      mint: NVDAX,
    });
  });

  it('drops a mint that is not a token of the asset', async () => {
    expect(await loadSharedAsset(client(detail), 'nvidia', OTHER)).toMatchObject({
      symbol: 'NVDA',
      mint: null,
    });
  });

  it('reads a malformed id or an upstream failure as null, without calling upstream twice', async () => {
    const bad = client(detail);
    expect(await loadSharedAsset(bad, '../etc', NVDAX)).toBeNull();
    expect(bad.rwaDetail).not.toHaveBeenCalled();
    expect(
      await loadSharedAsset(client(new UpstreamError('coingecko', 404, 'x')), 'nvidia', null),
    ).toBeNull();
  });
});

describe('appAssetHref', () => {
  it('opens the asset sheet in the Command Deck', () => {
    expect(appAssetHref('nvidia', NVDAX)).toBe(`/app?asset=nvidia&mint=${NVDAX}`);
    expect(appAssetHref('nvidia', null)).toBe('/app?asset=nvidia');
  });
});

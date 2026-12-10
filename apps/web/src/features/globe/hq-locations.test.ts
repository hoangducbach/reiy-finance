import { describe, expect, it } from 'vitest';
import { HQ_LOCATIONS, hqLocationOf, SOLANA_NODE } from './hq-locations';

const ASSET_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

describe('HQ_LOCATIONS', () => {
  it('holds valid CoinGecko-style ids, names and coordinates', () => {
    for (const location of HQ_LOCATIONS) {
      expect(location.assetId).toMatch(ASSET_ID);
      expect(location.name.trim()).not.toBe('');
      expect(location.ticker).toMatch(/^[A-Z]{1,5}$/);
      expect(location.city.trim()).not.toBe('');
      expect(Math.abs(location.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(location.lng)).toBeLessThanOrEqual(180);
    }
  });

  it('has one entry per asset id and per ticker', () => {
    const ids = HQ_LOCATIONS.map((location) => location.assetId);
    const tickers = HQ_LOCATIONS.map((location) => location.ticker);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(tickers).size).toBe(tickers.length);
  });

  it('never stacks two pins on the same spot', () => {
    const spots = HQ_LOCATIONS.map((location) => `${location.lat.toFixed(3)},${location.lng}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it('places the Solana node on the globe', () => {
    expect(Math.abs(SOLANA_NODE.lat)).toBeLessThanOrEqual(90);
    expect(Math.abs(SOLANA_NODE.lng)).toBeLessThanOrEqual(180);
  });

  it('looks locations up by id and returns null for unknown ids', () => {
    expect(hqLocationOf('nvidia')?.city).toBe('Santa Clara, US');
    expect(hqLocationOf('spdr-s-p-500-etf-trust')?.kind).toBe('exchange');
    expect(hqLocationOf('no-such-asset')).toBeNull();
  });
});

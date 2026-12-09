import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from './base64';

describe('base64 helpers', () => {
  it('round-trips every byte value', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    const encoded = bytesToBase64(bytes);
    expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
    expect(base64ToBytes(encoded)).toEqual(bytes);
  });

  it('decodes padded input', () => {
    expect(base64ToBytes('AQID')).toEqual(Uint8Array.of(1, 2, 3));
    expect(base64ToBytes('AQI=')).toEqual(Uint8Array.of(1, 2));
    expect(base64ToBytes('AQ==')).toEqual(Uint8Array.of(1));
  });

  it('handles buffers larger than one chunk', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => (index * 31) % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('rejects what the BFF would reject', () => {
    for (const bad of ['', 'AQI', 'AQ=', 'A-_B', 'AQID\n', '====']) {
      expect(() => base64ToBytes(bad)).toThrow(TypeError);
    }
  });
});

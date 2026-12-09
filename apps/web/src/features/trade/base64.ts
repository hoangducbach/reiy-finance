/**
 * Base64 <-> bytes for serialized transactions. The BFF sends the unsigned transaction as base64
 * and expects the signed one back the same way (apps/web/API.md, "Swap"); Privy signs bytes.
 */

/** Standard alphabet with padding, the only form the BFF accepts for `signedTransaction`. */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** @throws TypeError when `value` is not padded standard base64. */
export function base64ToBytes(value: string): Uint8Array {
  if (value.length === 0 || value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new TypeError('Not a base64 string');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Padded standard base64. Chunked so large buffers never overflow the argument limit. */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary);
}

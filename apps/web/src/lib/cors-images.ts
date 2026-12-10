import { httpsImageUrl } from '@reiy/core';

/**
 * Image hosts that answer with `access-control-allow-origin: *`, so their images can be WebGL
 * textures. `assets.coingecko.com` sends no CORS headers: a texture from it would taint the canvas
 * and fail to upload, so its logos stay off the 3D coin (spec §3.3).
 */
export const CORS_IMAGE_HOSTS: ReadonlySet<string> = new Set(['coin-images.coingecko.com']);

/** `url` when it is https on a CORS-safe host (fit for `crossOrigin="anonymous"`), else `null`. */
export function corsImageUrl(url: string | null | undefined): string | null {
  const safe = httpsImageUrl(url);
  return safe !== null && CORS_IMAGE_HOSTS.has(new URL(safe).hostname) ? safe : null;
}

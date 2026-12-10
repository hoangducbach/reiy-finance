/** Image URL rules shared by the BFF (which filters upstream logos) and the browser. */

/** CoinGecko image sizes, as in `/rwas/{id}` and `/rwas/issuers/{id}`. */
export interface ImageUrlSet {
  large?: string;
  small?: string;
  thumb?: string;
}

/** Longer URLs are not CoinGecko image links; refuse them rather than pass them to clients. */
const MAX_IMAGE_URL_LENGTH = 2048;

/**
 * `value` when it is an absolute `https:` URL without credentials, else `null`. Image links from
 * CoinGecko are shown in the browser and loaded as WebGL textures, so anything else (`http:`,
 * `data:`, `javascript:`, relative paths) is dropped instead of being passed on.
 */
export function httpsImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > MAX_IMAGE_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  return url.href;
}

/**
 * One logo URL from a CoinGecko image field: an image set (`/rwas/{id}`,
 * `/rwas/issuers/{id}`) prefers `small` (about 64 px, enough for avatars and the coin texture),
 * then `thumb`, then `large`; a plain string (`/rwas/markets` `image`) is used as is. `null`
 * when no candidate is an https URL.
 */
export function pickImageUrl(image: ImageUrlSet | string | null | undefined): string | null {
  if (image === null || image === undefined) return null;
  if (typeof image === 'string') return httpsImageUrl(image);
  for (const candidate of [image.small, image.thumb, image.large]) {
    const url = httpsImageUrl(candidate);
    if (url !== null) return url;
  }
  return null;
}

/** HTTP 451 Unavailable For Legal Reasons (spec §6.1). */
export const GEO_BLOCKED_STATUS = 451;

/** Countries (ISO 3166-1 alpha-2) blocked from transaction endpoints. */
const BLOCKED_COUNTRIES: ReadonlySet<string> = new Set(['US']);

/** Transaction execution endpoints covered by geofencing. */
const BLOCKED_PATH_PREFIXES: readonly string[] = ['/api/swap', '/api/actions'];

export interface GeoRequestInfo {
  /** Value of the geolocation header (e.g. `x-vercel-ip-country`), if any. */
  country: string | null | undefined;
  /** URL pathname without query string. */
  pathname: string;
}

function isUnderPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * True when the request must be rejected with {@link GEO_BLOCKED_STATUS}:
 * it comes from a blocked country and targets `/api/swap` or `/api/actions`
 * (or anything below them). A missing country is not blocked.
 */
export function isGeoBlockedRequest({ country, pathname }: GeoRequestInfo): boolean {
  if (!country) return false;
  if (!BLOCKED_COUNTRIES.has(country.trim().toUpperCase())) return false;
  return BLOCKED_PATH_PREFIXES.some((prefix) => isUnderPrefix(pathname, prefix));
}

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { COUNTRY_HEADER, decideGeofence } from '@/server/geofence/geofence';

/**
 * US geofencing for the transaction endpoints (spec §6.1). Runs on the Edge runtime: keep imports
 * edge-safe (see `src/server/geofence/geofence.ts`).
 */
export function middleware(request: NextRequest): NextResponse {
  const decision = decideGeofence({
    method: request.method,
    pathname: request.nextUrl.pathname,
    country: request.headers.get(COUNTRY_HEADER),
  });
  if (!decision.blocked) return NextResponse.next();
  return new NextResponse(JSON.stringify(decision.body), {
    status: decision.status,
    headers: decision.headers,
  });
}

export const config = {
  matcher: ['/api/swap/:path*', '/api/actions/:path*', '/api/commands/prepare'],
};

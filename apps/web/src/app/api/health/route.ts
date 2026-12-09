import { jsonResponse } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Liveness probe. Does not touch config or upstream services. */
export function GET(): Response {
  return jsonResponse({ status: 'ok' });
}

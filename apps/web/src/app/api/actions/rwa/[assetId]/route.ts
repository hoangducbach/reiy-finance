import { getServerDeps } from '@/server/deps';
import { actionOptionsResponse, withActionErrorHandling } from '@/server/handlers/actions/http';
import { getRwaAction, postRwaAction } from '@/server/handlers/actions/rwa';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ assetId: string }>;
}

/** Blink metadata for one RWA token (`?mint=`). */
export const GET = withActionErrorHandling(async (request: Request, context: RouteContext) =>
  getRwaAction(request, await context.params, getServerDeps()),
);

/** Unsigned USDC → RWA buy transaction for `{ account }` (`?mint=&amount=`). */
export const POST = withActionErrorHandling(async (request: Request, context: RouteContext) =>
  postRwaAction(request, await context.params, getServerDeps()),
);

/** Blink client preflight. */
export function OPTIONS(): Response {
  return actionOptionsResponse();
}

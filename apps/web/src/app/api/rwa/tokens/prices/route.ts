import { getServerDeps } from '@/server/deps';
import { handleTokenPrices } from '@/server/handlers/rwa/tokens';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleTokenPrices(request, getServerDeps()),
);

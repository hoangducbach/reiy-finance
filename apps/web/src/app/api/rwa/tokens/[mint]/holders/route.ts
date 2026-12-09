import { getServerDeps } from '@/server/deps';
import { handleTokenHolders } from '@/server/handlers/rwa/tokens';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ mint: string }> }) =>
    handleTokenHolders(request, await params, getServerDeps()),
);

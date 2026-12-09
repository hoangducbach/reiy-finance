import { getServerDeps } from '@/server/deps';
import { handleAssetTickers } from '@/server/handlers/rwa/assets';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) =>
    handleAssetTickers(request, await params, getServerDeps()),
);

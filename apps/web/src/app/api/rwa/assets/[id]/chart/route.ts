import { getServerDeps } from '@/server/deps';
import { handleAssetChart } from '@/server/handlers/rwa/assets';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) =>
    handleAssetChart(request, await params, getServerDeps()),
);

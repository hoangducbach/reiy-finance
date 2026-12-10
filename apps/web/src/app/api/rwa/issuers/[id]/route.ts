import { getServerDeps } from '@/server/deps';
import { handleIssuer } from '@/server/handlers/rwa/issuers';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) =>
    handleIssuer(request, await params, getServerDeps()),
);

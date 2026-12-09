import { getServerDeps } from '@/server/deps';
import { handleReferencePrice } from '@/server/handlers/reference-price/quote';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ symbol: string }> }) =>
    handleReferencePrice(request, await params, getServerDeps()),
);

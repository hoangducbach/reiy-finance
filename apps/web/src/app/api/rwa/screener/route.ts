import { getServerDeps } from '@/server/deps';
import { handleScreener } from '@/server/handlers/rwa/screener';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleScreener(request, getServerDeps()),
);

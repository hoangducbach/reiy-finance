import { getServerDeps } from '@/server/deps';
import { handleIssuers } from '@/server/handlers/rwa/issuers';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleIssuers(request, getServerDeps()),
);

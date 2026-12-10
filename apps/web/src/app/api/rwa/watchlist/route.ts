import { getCommandHub } from '@/server/commands/instance';
import { handleWatchlist } from '@/server/handlers/rwa/watchlist';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleWatchlist(request, getCommandHub),
);

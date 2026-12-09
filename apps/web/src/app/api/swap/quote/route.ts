import { getServerDeps } from '@/server/deps';
import { handleSwapQuote } from '@/server/handlers/swap/quote';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withErrorHandling((request: Request) =>
  handleSwapQuote(request, getServerDeps()),
);

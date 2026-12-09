import { getServerDeps } from '@/server/deps';
import { handleSwapExecute } from '@/server/handlers/swap/execute';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withErrorHandling((request: Request) =>
  handleSwapExecute(request, getServerDeps()),
);

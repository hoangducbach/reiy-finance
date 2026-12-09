import { handleCommandStream } from '@/server/commands/stream';
import { getCommandHub } from '@/server/commands/instance';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleCommandStream(request, getCommandHub),
);

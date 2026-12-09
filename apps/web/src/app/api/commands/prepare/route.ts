import { getCommandHub } from '@/server/commands/instance';
import { handleCommandPrepare } from '@/server/commands/prepare';
import { getServerDeps } from '@/server/deps';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withErrorHandling((request: Request) =>
  handleCommandPrepare(request, getServerDeps(), getCommandHub),
);

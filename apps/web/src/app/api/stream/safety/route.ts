import { withErrorHandling } from '@/server/http';
import { handleSafetyStream } from '@/server/streams/handlers';
import { getSafetyHub } from '@/server/streams/hubs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handleSafetyStream(request, getSafetyHub),
);

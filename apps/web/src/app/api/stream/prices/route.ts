import { withErrorHandling } from '@/server/http';
import { handlePriceStream } from '@/server/streams/handlers';
import { getPriceHub } from '@/server/streams/hubs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(async (request: Request) =>
  handlePriceStream(request, getPriceHub),
);

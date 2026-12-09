import { getServerDeps } from '@/server/deps';
import { handleWalletPnl } from '@/server/handlers/rwa/wallets';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ address: string }> }) =>
    handleWalletPnl(request, await params, getServerDeps()),
);

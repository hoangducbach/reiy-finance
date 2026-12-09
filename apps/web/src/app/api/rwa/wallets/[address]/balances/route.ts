import { getServerDeps } from '@/server/deps';
import { handleWalletBalances } from '@/server/handlers/rwa/wallets';
import { withErrorHandling } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ address: string }> }) =>
    handleWalletBalances(request, await params, getServerDeps()),
);

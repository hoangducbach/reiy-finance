import { getActionsJson } from '@/server/handlers/actions/actions-json';
import { actionOptionsResponse } from '@/server/handlers/actions/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Solana Actions rules mapping website URLs to the Actions API (spec §5.1). */
export function GET(): Response {
  return getActionsJson();
}

export function OPTIONS(): Response {
  return actionOptionsResponse();
}

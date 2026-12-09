import type { Command, CommandRemovalReason } from '@reiy/core';
import { isAddress } from '@solana/kit';

/** Command Feed SSE route (apps/web/API.md, "Commands (Command Feed)"). */
export const COMMANDS_STREAM_PATH = '/api/stream/commands';

/** The feed shows at most this many commands (spec §8.3). */
export const MAX_VISIBLE_COMMANDS = 5;

/** Events of `GET /api/stream/commands`, keyed by SSE event name. */
export interface CommandStreamEvents {
  snapshot: { commands: Command[]; attribution?: string };
  upsert: { command: Command };
  remove: { id: string; reason: CommandRemovalReason };
}

/**
 * Stream URL, with `?wallet=` for a personal feed. The BFF answers an invalid wallet with a 400
 * before the stream starts, which `EventSource` cannot read, so only a valid base58 address is
 * sent; anything else gets the shared feed.
 */
export function commandsStreamUrl(wallet: string | null | undefined): string {
  const address = wallet?.trim();
  if (!address || !isAddress(address)) return COMMANDS_STREAM_PATH;
  return `${COMMANDS_STREAM_PATH}?wallet=${encodeURIComponent(address)}`;
}

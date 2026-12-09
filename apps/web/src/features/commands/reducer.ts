import type { Command } from '@reiy/core';
import { MAX_VISIBLE_COMMANDS } from './api';

/**
 * Client copy of the Command Feed, driven by the SSE events of `/api/stream/commands`. The server
 * ranks the feed; the client keeps its order and never re-sorts.
 */
export interface CommandFeedState {
  /** False until the first `snapshot` arrives. */
  loaded: boolean;
  commands: Command[];
  /** "Powered by CoinGecko API" from the snapshot. */
  attribution: string | null;
}

export type CommandFeedAction =
  | { type: 'snapshot'; commands: readonly Command[]; attribution?: string | null }
  | { type: 'upsert'; command: Command }
  | { type: 'remove'; id: string };

export const initialCommandFeedState: CommandFeedState = {
  loaded: false,
  commands: [],
  attribution: null,
};

export function commandFeedReducer(
  state: CommandFeedState,
  action: CommandFeedAction,
): CommandFeedState {
  switch (action.type) {
    case 'snapshot':
      // Every (re)connection starts with a snapshot, so it replaces the whole list.
      return {
        loaded: true,
        commands: dedupeById(action.commands).slice(0, MAX_VISIBLE_COMMANDS),
        attribution: action.attribution ?? state.attribution,
      };

    case 'upsert': {
      const index = state.commands.findIndex((command) => command.id === action.command.id);
      if (index !== -1) {
        // Same id: the command changed in place (ids are `{type}:{assetId}:{mint}`).
        const commands = state.commands.slice();
        commands[index] = action.command;
        return { ...state, commands };
      }
      // `upsert` carries no rank. The server sends `RANKED_OUT` removals before it adds, so a new
      // command goes last; the cap only guards against a missed removal.
      return {
        ...state,
        commands: [...state.commands, action.command].slice(0, MAX_VISIBLE_COMMANDS),
      };
    }

    case 'remove': {
      if (!state.commands.some((command) => command.id === action.id)) return state;
      return { ...state, commands: state.commands.filter((command) => command.id !== action.id) };
    }
  }
}

function dedupeById(commands: readonly Command[]): Command[] {
  const seen = new Set<string>();
  return commands.filter((command) => {
    if (seen.has(command.id)) return false;
    seen.add(command.id);
    return true;
  });
}

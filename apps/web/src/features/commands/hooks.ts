'use client';

import { useCallback, useReducer, useState } from 'react';
import { useEventSource, type EventSourceHandlers } from '@/hooks/use-event-source';
import { commandsStreamUrl, type CommandStreamEvents } from './api';
import { commandFeedReducer, initialCommandFeedState, type CommandFeedState } from './reducer';

/**
 * - `connecting`: no event on this connection yet.
 * - `live`: the stream is open.
 * - `reconnecting`: the stream dropped and `EventSource` is retrying; the list is stale.
 * - `failed`: the server refused the stream (a 4xx/5xx before it started); `EventSource` gave up.
 */
export type CommandFeedConnection = 'connecting' | 'live' | 'reconnecting' | 'failed';

export interface CommandFeed extends CommandFeedState {
  connection: CommandFeedConnection;
  /** Epoch ms of the last event, for the "updated n s ago" hint. */
  lastEventAt: number | null;
  /** Opens the stream again after `failed`. A user action, never a timer: no polling. */
  retry: () => void;
}

export interface UseCommandFeedOptions {
  /** Injected for tests; defaults to `new EventSource(url)`. */
  createEventSource?: (url: string) => EventSource;
}

/** `EventSource.CLOSED`, spelled out so the hook also runs where `EventSource` is faked. */
const EVENT_SOURCE_CLOSED = 2;

/** Subscribes to the Command Feed, personal when `wallet` is a Solana address. */
export function useCommandFeed(
  wallet: string | null,
  options: UseCommandFeedOptions = {},
): CommandFeed {
  const [state, dispatch] = useReducer(commandFeedReducer, initialCommandFeedState);
  const url = commandsStreamUrl(wallet);
  // The URL whose stream the server refused. Keyed by URL so a new wallet gets a fresh try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === url;

  const { createEventSource: create } = options;
  const createEventSource = useCallback(
    (streamUrl: string) => {
      const source = create ? create(streamUrl) : new EventSource(streamUrl);
      // A refused stream (JSON 400, 5xx before the first byte) closes for good; a dropped one
      // stays CONNECTING while the browser retries. Only the first one is an error state.
      source.addEventListener('error', () => {
        if (source.readyState === EVENT_SOURCE_CLOSED) setFailedUrl(streamUrl);
      });
      return source;
    },
    [create],
  );

  const handlers: EventSourceHandlers<CommandStreamEvents> = {
    snapshot: (data) => {
      if (!Array.isArray(data?.commands)) return;
      dispatch({ type: 'snapshot', commands: data.commands, attribution: data.attribution });
    },
    upsert: (data) => {
      if (typeof data?.command?.id !== 'string') return;
      dispatch({ type: 'upsert', command: data.command });
    },
    remove: (data) => {
      if (typeof data?.id !== 'string') return;
      dispatch({ type: 'remove', id: data.id });
    },
  };

  const { status, lastEventAt } = useEventSource<CommandStreamEvents>(
    failed ? null : url,
    handlers,
    { createEventSource },
  );

  const retry = useCallback(() => setFailedUrl(null), []);

  return { ...state, connection: toConnection(status, failed), lastEventAt, retry };
}

function toConnection(
  status: ReturnType<typeof useEventSource>['status'],
  failed: boolean,
): CommandFeedConnection {
  if (failed) return 'failed';
  switch (status) {
    case 'open':
      return 'live';
    case 'connecting':
      return 'connecting';
    // `closed` without a failure: the tab was hidden for a while; it reopens when visible.
    case 'error':
    case 'closed':
      return 'reconnecting';
  }
}

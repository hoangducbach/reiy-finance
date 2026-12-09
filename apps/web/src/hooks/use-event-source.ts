'use client';

import { useEffect, useRef, useState } from 'react';

export type EventSourceStatus = 'connecting' | 'open' | 'error' | 'closed';

/** One handler per SSE event name; `data` is the event's JSON-parsed `data` line. */
export type EventSourceHandlers<Events extends object> = {
  [Name in keyof Events]?: (data: Events[Name]) => void;
};

export interface UseEventSourceOptions {
  /** Close the stream after the tab has been hidden this long. Default 5 minutes. */
  hiddenTimeoutMs?: number;
  /** Called when an event's `data` is not JSON; the event is skipped either way. */
  onParseError?: (eventName: string, error: unknown) => void;
  /** Injected for tests; defaults to `new EventSource(url)`. */
  createEventSource?: (url: string) => EventSource;
}

export interface UseEventSourceResult {
  status: EventSourceStatus;
  /**
   * Epoch ms of the last handled event, or null before the first one. Updated at most once per
   * second, which is all an "updated n s ago" hint needs, so fast streams do not re-render the
   * caller on every tick. Heartbeat comments never reach `EventSource` listeners, so they do not
   * count.
   */
  lastEventAt: number | null;
}

export const DEFAULT_HIDDEN_TIMEOUT_MS = 5 * 60_000;

/**
 * Subscribes to a BFF SSE stream (`/api/stream/*`). `EventSource` reconnects on its own and the
 * BFF sends a fresh `snapshot` on every connection, so there is no polling fallback here
 * (FRONTEND.md §7). The stream closes on unmount, when `url` changes or becomes null, and after
 * the tab stays hidden for `hiddenTimeoutMs`; it reopens when the tab is visible again.
 *
 * Handlers live in a ref, so callers may pass a new object on every render. Only the set of event
 * names matters: changing it reconnects.
 */
export function useEventSource<Events extends object>(
  url: string | null,
  handlers: EventSourceHandlers<Events>,
  options: UseEventSourceOptions = {},
): UseEventSourceResult {
  const { hiddenTimeoutMs = DEFAULT_HIDDEN_TIMEOUT_MS } = options;

  const handlersRef = useRef(handlers);
  const optionsRef = useRef(options);
  useEffect(() => {
    handlersRef.current = handlers;
    optionsRef.current = options;
  });

  const [status, setStatus] = useState<EventSourceStatus>(url ? 'connecting' : 'closed');
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);

  // Pause after a long hidden spell; resume as soon as the tab is visible.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onVisibilityChange = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        timer = setTimeout(() => setPaused(true), hiddenTimeoutMs);
      } else {
        setPaused(false);
      }
    };

    onVisibilityChange();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [hiddenTimeoutMs]);

  const eventNamesKey = Object.keys(handlers).sort().join(',');

  useEffect(() => {
    if (!url || paused) {
      setStatus('closed');
      return;
    }

    const create = optionsRef.current.createEventSource ?? ((u: string) => new EventSource(u));
    const source = create(url);
    setStatus('connecting');

    const onOpen = () => setStatus('open');
    // EventSource retries by itself while readyState is CONNECTING; CLOSED means it gave up (for
    // example a 4xx JSON answer before the stream started). Either way the data is now stale.
    const onError = () => setStatus('error');

    const listeners = eventNamesKey
      .split(',')
      .filter(Boolean)
      .map((name) => {
        const listener = (event: Event) => {
          const handler = (
            handlersRef.current as Record<string, ((data: unknown) => void) | undefined>
          )[name];
          if (!handler) return;

          let data: unknown;
          try {
            data = JSON.parse((event as MessageEvent<string>).data);
          } catch (error) {
            reportParseError(optionsRef.current, name, error);
            return;
          }

          handler(data);
          const now = Date.now();
          setLastEventAt((previous) =>
            previous !== null && now - previous < 1000 ? previous : now,
          );
          setStatus('open');
        };
        source.addEventListener(name, listener);
        return [name, listener] as const;
      });

    source.addEventListener('open', onOpen);
    source.addEventListener('error', onError);

    return () => {
      source.removeEventListener('open', onOpen);
      source.removeEventListener('error', onError);
      for (const [name, listener] of listeners) source.removeEventListener(name, listener);
      source.close();
    };
  }, [url, paused, eventNamesKey]);

  return { status, lastEventAt };
}

function reportParseError(options: UseEventSourceOptions, name: string, error: unknown): void {
  if (options.onParseError) {
    options.onParseError(name, error);
  } else if (process.env.NODE_ENV === 'development') {
    console.warn(`[useEventSource] "${name}" event data is not JSON; skipped.`, error);
  }
}

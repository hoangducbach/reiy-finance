/** Headers every SSE response carries. `no-transform` keeps compression proxies from buffering. */
export const SSE_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  connection: 'keep-alive',
  'x-accel-buffering': 'no',
};

export const SSE_HEARTBEAT_MS = 15_000;
/** Reconnect delay hint sent to EventSource. */
export const SSE_RETRY_MS = 3_000;

export interface SseSink {
  /** Sends `event: <event>` with `data: <JSON>`. A no-op once the stream is closed. */
  send(event: string, data: unknown): void;
  close(): void;
  readonly closed: boolean;
}

export interface SseOptions {
  heartbeatMs?: number;
  retryMs?: number;
}

/** One SSE frame. JSON.stringify never emits raw newlines, so `data` stays on one line. */
export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Builds a `text/event-stream` response. `start` runs once the stream is open and may return a
 * cleanup function, which runs exactly once when the client aborts, the stream is cancelled or
 * `sink.close()` is called.
 */
export function createSseResponse(
  signal: AbortSignal,
  start: (sink: SseSink) => (() => void) | void,
  options: SseOptions = {},
): Response {
  const encoder = new TextEncoder();
  const heartbeatMs = options.heartbeatMs ?? SSE_HEARTBEAT_MS;
  const retryMs = options.retryMs ?? SSE_RETRY_MS;

  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let closed = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let cleanup: (() => void) | undefined;

  function write(text: string): void {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      finish();
    }
  }

  function runCleanup(): void {
    const fn = cleanup;
    cleanup = undefined;
    try {
      fn?.();
    } catch (error) {
      console.error('[bff] SSE cleanup failed', error);
    }
  }

  function finish(): void {
    if (closed) return;
    closed = true;
    if (heartbeat !== undefined) clearInterval(heartbeat);
    heartbeat = undefined;
    signal.removeEventListener('abort', finish);
    runCleanup();
    try {
      controller?.close();
    } catch {
      // Already closed or errored by the runtime.
    }
  }

  const sink: SseSink = {
    send(event, data) {
      write(formatSseEvent(event, data));
    },
    close: finish,
    get closed() {
      return closed;
    },
  };

  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      write(`retry: ${retryMs}\n\n`);
      heartbeat = setInterval(() => write(': heartbeat\n\n'), heartbeatMs);
      // start() always runs so whatever it acquires is released through its cleanup, even when
      // the client is already gone.
      const result = start(sink);
      if (typeof result === 'function') {
        cleanup = result;
        if (closed) runCleanup();
      }
      if (signal.aborted) finish();
      else if (!closed) signal.addEventListener('abort', finish, { once: true });
    },
    cancel() {
      finish();
    },
  });

  return new Response(body, { status: 200, headers: SSE_HEADERS });
}

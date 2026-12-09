// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_HIDDEN_TIMEOUT_MS, useEventSource } from './use-event-source';

class FakeEventSource extends EventTarget {
  static instances: FakeEventSource[] = [];
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  emitOpen(): void {
    this.dispatchEvent(new Event('open'));
  }

  emitError(): void {
    this.dispatchEvent(new Event('error'));
  }

  emit(name: string, data: string): void {
    this.dispatchEvent(new MessageEvent(name, { data }));
  }

  static latest(): FakeEventSource {
    const instance = FakeEventSource.instances.at(-1);
    if (!instance) throw new Error('no EventSource was created');
    return instance;
  }
}

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(state: DocumentVisibilityState): void {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

interface Events {
  snapshot: { commands: string[] };
  upsert: { id: string };
}

beforeEach(() => {
  FakeEventSource.instances = [];
  visibility = 'visible';
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useEventSource', () => {
  it('opens the stream and tracks its status', () => {
    const { result } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot: () => {} }),
    );

    expect(FakeEventSource.latest().url).toBe('/api/stream/commands');
    expect(result.current.status).toBe('connecting');

    act(() => FakeEventSource.latest().emitOpen());
    expect(result.current.status).toBe('open');

    act(() => FakeEventSource.latest().emitError());
    expect(result.current.status).toBe('error');

    act(() => FakeEventSource.latest().emitOpen());
    expect(result.current.status).toBe('open');
  });

  it('passes JSON-parsed data to the handler of each event name', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const snapshot = vi.fn();
    const upsert = vi.fn();
    const { result } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot, upsert }),
    );

    act(() => FakeEventSource.latest().emit('snapshot', '{"commands":["a"]}'));
    act(() => FakeEventSource.latest().emit('upsert', '{"id":"b"}'));

    expect(snapshot).toHaveBeenCalledWith({ commands: ['a'] });
    expect(upsert).toHaveBeenCalledWith({ id: 'b' });
    expect(result.current.lastEventAt).toBe(Date.parse('2026-01-01T00:00:00Z'));
  });

  it('ignores unsubscribed events and data that is not JSON', () => {
    const snapshot = vi.fn();
    const onParseError = vi.fn();
    const { result } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot }, { onParseError }),
    );

    act(() => FakeEventSource.latest().emit('snapshot', 'not json'));
    act(() => FakeEventSource.latest().emit('message', '{"ignored":true}'));

    expect(snapshot).not.toHaveBeenCalled();
    expect(onParseError).toHaveBeenCalledWith('snapshot', expect.any(SyntaxError));
    expect(result.current.lastEventAt).toBeNull();
  });

  it('updates lastEventAt at most once per second', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.parse('2026-01-01T00:00:00Z');
    vi.setSystemTime(start);
    const { result } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { upsert: () => {} }),
    );

    act(() => FakeEventSource.latest().emit('upsert', '{"id":"a"}'));
    vi.setSystemTime(start + 400);
    act(() => FakeEventSource.latest().emit('upsert', '{"id":"b"}'));
    expect(result.current.lastEventAt).toBe(start);

    vi.setSystemTime(start + 1_200);
    act(() => FakeEventSource.latest().emit('upsert', '{"id":"c"}'));
    expect(result.current.lastEventAt).toBe(start + 1_200);
  });

  it('calls the latest handlers without reconnecting', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ handler }) => useEventSource<Events>('/api/stream/commands', { upsert: handler }),
      { initialProps: { handler: first } },
    );

    rerender({ handler: second });
    act(() => FakeEventSource.latest().emit('upsert', '{"id":"a"}'));

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ id: 'a' });
  });

  it('closes on unmount', () => {
    const { unmount } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot: () => {} }),
    );
    const source = FakeEventSource.latest();

    unmount();

    expect(source.closed).toBe(true);
  });

  it('reconnects when the url changes and closes when it becomes null', () => {
    const snapshot = vi.fn();
    const { result, rerender } = renderHook(
      ({ url }: { url: string | null }) => useEventSource<Events>(url, { snapshot }),
      { initialProps: { url: '/api/stream/prices?mints=a' as string | null } },
    );
    const first = FakeEventSource.latest();

    rerender({ url: '/api/stream/prices?mints=a,b' });
    const second = FakeEventSource.latest();
    expect(first.closed).toBe(true);
    expect(second.url).toBe('/api/stream/prices?mints=a,b');

    // Events from the old stream no longer reach the handler.
    act(() => first.emit('snapshot', '{"commands":[]}'));
    expect(snapshot).not.toHaveBeenCalled();

    rerender({ url: null });
    expect(second.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(result.current.status).toBe('closed');
  });

  it('does not connect without a url', () => {
    const { result } = renderHook(() => useEventSource<Events>(null, { snapshot: () => {} }));

    expect(FakeEventSource.instances).toHaveLength(0);
    expect(result.current.status).toBe('closed');
  });

  it('pauses after the tab stays hidden and resumes when it is visible', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot: () => {} }),
    );
    const first = FakeEventSource.latest();

    act(() => setVisibility('hidden'));
    act(() => vi.advanceTimersByTime(DEFAULT_HIDDEN_TIMEOUT_MS - 1));
    expect(first.closed).toBe(false);

    act(() => vi.advanceTimersByTime(1));
    expect(first.closed).toBe(true);
    expect(result.current.status).toBe('closed');

    act(() => setVisibility('visible'));
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.latest().closed).toBe(false);
    expect(result.current.status).toBe('connecting');
  });

  it('keeps the stream when the tab comes back before the timeout', () => {
    vi.useFakeTimers();
    renderHook(() =>
      useEventSource<Events>(
        '/api/stream/commands',
        { snapshot: () => {} },
        { hiddenTimeoutMs: 1_000 },
      ),
    );

    act(() => setVisibility('hidden'));
    act(() => vi.advanceTimersByTime(999));
    act(() => setVisibility('visible'));
    act(() => vi.advanceTimersByTime(10_000));

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.latest().closed).toBe(false);
  });

  it('uses an injected factory', () => {
    const createEventSource = vi.fn((url: string) => new FakeEventSource(url) as never);
    renderHook(() =>
      useEventSource<Events>('/api/stream/commands', { snapshot: () => {} }, { createEventSource }),
    );

    expect(createEventSource).toHaveBeenCalledWith('/api/stream/commands');
  });
});

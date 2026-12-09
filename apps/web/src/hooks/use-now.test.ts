// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './use-now';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useNow', () => {
  it('ticks at the given interval and stops on unmount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { result, unmount } = renderHook(() => useNow(1000));
    expect(result.current).toBe(1_000_000);

    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(1_001_000);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

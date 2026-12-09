'use client';

import { useEffect, useState } from 'react';

/**
 * The current time in epoch ms, refreshed every `intervalMs`. It only re-renders the component
 * that calls it, so "updated n s ago" hints tick without polling any data. Keep it in a small
 * leaf component so the rest of the screen does not re-render every second.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}

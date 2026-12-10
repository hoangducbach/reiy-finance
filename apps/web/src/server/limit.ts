/** Runs a task once a slot is free and resolves or rejects with the task's own outcome. */
export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * Runs at most `max` tasks at once; the others wait their turn in call order. Bounds bursts of
 * upstream calls, such as Solana RPC reads, that would otherwise hit a per-second rate limit.
 */
export function createLimiter(max: number): Limiter {
  if (!Number.isInteger(max) || max < 1) {
    throw new RangeError(`concurrency limit must be a positive integer, got ${max}`);
  }
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      // Hand the slot straight to the next waiter, so a newcomer cannot jump the queue.
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

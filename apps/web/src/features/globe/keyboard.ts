/**
 * Arrow-key cycling through the pins while the globe has focus. Pins are ordered west to east, so
 * Right and Down go east, Left and Up go west, and both ends wrap. Home and End jump to the ends.
 * Returns null for keys the globe does not handle, so they keep their default behaviour.
 */
export function cyclePin(key: string, current: number | null, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return current === null ? 0 : (current + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return current === null ? count - 1 : (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

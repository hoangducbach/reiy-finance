import type { MouseEvent } from 'react';
import { REDUCED_MOTION_QUERY } from '@/components/three/use-three-gate';

/** Id of the Command Feed block on the landing; the in-page CTAs link to `#commands`. */
export const COMMANDS_ANCHOR_ID = 'commands';
export const COMMANDS_HREF = `#${COMMANDS_ANCHOR_ID}`;

/**
 * Click handler for links to `#commands`: scrolls smoothly (instantly under reduced motion) and
 * moves focus to the feed, so keyboard users continue from there. Without the target the link
 * keeps its native jump.
 */
export function scrollToCommands(event: MouseEvent<HTMLElement>): void {
  const target = document.getElementById(COMMANDS_ANCHOR_ID);
  if (!target) return;
  event.preventDefault();
  const reduce = window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  target.focus({ preventScroll: true });
}

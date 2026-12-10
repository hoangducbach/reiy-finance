'use client';

import { REDUCED_MOTION_QUERY } from '@/components/three/use-three-gate';
import { useMediaQuery } from '@/hooks/use-media-query';

/** Ease-out curve of the landing reveals (design-system.md §5: ease-out when entering). */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/**
 * `prefers-reduced-motion`, hydration-safe: `false` on the server and the first client render,
 * then the real value. Motion's own hook reads the media query during the first render, which
 * would make the server HTML and the client tree differ for users who reduce motion.
 */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION_QUERY);
}

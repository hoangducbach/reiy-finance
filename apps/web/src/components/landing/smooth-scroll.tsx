'use client';

import 'lenis/dist/lenis.css';
import { useEffect } from 'react';
import { usePrefersReducedMotion } from './motion';

/** Marks a landing section the scroll can settle on. */
export const SNAP_SECTION_ATTR = 'data-snap-section';

/**
 * Smooth wheel scrolling for the landing (Lenis), and a gentle snap: when a scroll comes to rest
 * close to a section's top, it glides the rest of the way (`proximity`, so a stop far from any
 * section stays where it is and long sections read freely). Touch keeps native scrolling. Off
 * under reduced motion. Loaded on the client only, after first paint.
 */
export function LandingSmoothScroll() {
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reduceMotion) return;
    let disposed = false;
    let dispose = () => {};
    void Promise.all([import('lenis'), import('lenis/snap')]).then(
      ([{ default: Lenis }, { default: Snap }]) => {
        if (disposed) return;
        const lenis = new Lenis({ autoRaf: true, lerp: 0.1, anchors: true });
        const snap = new Snap(lenis, {
          type: 'proximity',
          // Settle only when a section top is within 30% of the screen height.
          distanceThreshold: '30%',
          debounce: 200,
          duration: 0.8,
        });
        const sections = Array.from(
          document.querySelectorAll<HTMLElement>(`[${SNAP_SECTION_ATTR}]`),
        );
        snap.addElements(sections, { align: 'start' });
        dispose = () => {
          snap.destroy();
          lenis.destroy();
        };
      },
    );
    return () => {
      disposed = true;
      dispose();
    };
  }, [reduceMotion]);

  return null;
}

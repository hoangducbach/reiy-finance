'use client';

import { useEffect, useState, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { detectWebGL } from './webgl';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
export const SMALL_SCREEN_QUERY = '(max-width: 640px)';

export interface ThreeGate {
  /** True once the 3D chunk may load: WebGL works, the box was near the viewport, the page idled. */
  mount: boolean;
  /** The box is on screen and the tab is visible: the scene may render frames. */
  active: boolean;
  reducedMotion: boolean;
  smallScreen: boolean;
}

/**
 * Decides when a 3D scene loads and when it renders. Nothing happens on the server or in the
 * first client render, so the HTML and hydration only ever contain the 2D fallback.
 */
export function useThreeGate(ref: RefObject<Element | null>): ThreeGate {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const smallScreen = useMediaQuery(SMALL_SCREEN_QUERY);
  const [mount, setMount] = useState(false);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    // A margin so the chunk starts loading just before the box scrolls in.
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  useEffect(() => {
    const update = () => setPageVisible(document.visibilityState !== 'hidden');
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (mount || !inView) return;
    return whenIdle(() => {
      if (detectWebGL()) setMount(true);
    });
  }, [mount, inView]);

  return { mount, active: inView && pageVisible, reducedMotion, smallScreen };
}

/** Runs `task` when the main thread is idle (after hydration work); returns a cancel function. */
function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 200);
  return () => window.clearTimeout(id);
}

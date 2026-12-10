'use client';

import { Component, Suspense, useCallback, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useThreeGate } from './use-three-gate';

/** What every lazily loaded scene receives from its stage. */
export interface ThreeSceneProps {
  /** Motion allowed (no reduced-motion preference): idle motion, inertia, easing. */
  animate: boolean;
  /** On screen and tab visible: render frames; otherwise stay on the last frame. */
  active: boolean;
  smallScreen: boolean;
  /** Call once the first frame is drawn, so the stage can fade the 2D fallback out. */
  onReady: () => void;
}

interface ThreeStageProps {
  className?: string;
  /** The 2D look, rendered on the server, before the scene loads, and when WebGL is missing. */
  fallback: ReactNode;
  /** Renders the lazy scene. Called only after the gate opens. */
  scene: (props: ThreeSceneProps) => ReactNode;
}

/**
 * The lazy client boundary for every 3D canvas: reserves the box, shows the 2D fallback first,
 * loads the scene chunk only when WebGL works and the box is near the viewport, cross-fades once
 * the first frame is drawn, and goes back to the fallback for good if the scene throws.
 */
export function ThreeStage({ className, fallback, scene }: ThreeStageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const gate = useThreeGate(ref);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => {
    setFailed(true);
    setReady(false);
  }, []);
  const show3d = gate.mount && !failed;

  return (
    <div ref={ref} className={cn('relative', className)} data-three-state={stateOf(show3d, ready)}>
      <div
        aria-hidden={show3d && ready ? true : undefined}
        className={cn(
          'absolute inset-0 transition-opacity duration-500 ease-out motion-reduce:transition-none',
          show3d && ready && 'pointer-events-none opacity-0',
        )}
      >
        {fallback}
      </div>
      {show3d && (
        <SceneErrorBoundary onError={onError}>
          <Suspense fallback={null}>
            {scene({
              animate: !gate.reducedMotion,
              active: gate.active,
              smallScreen: gate.smallScreen,
              onReady,
            })}
          </Suspense>
        </SceneErrorBoundary>
      )}
    </div>
  );
}

function stateOf(show3d: boolean, ready: boolean): 'fallback' | 'loading' | 'ready' {
  if (!show3d) return 'fallback';
  return ready ? 'ready' : 'loading';
}

class SceneErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    // The 3D layer is decoration: keep the 2D fallback and log why (lost context, font 404, ...).
    console.warn('3D scene failed; showing the 2D fallback.', error);
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

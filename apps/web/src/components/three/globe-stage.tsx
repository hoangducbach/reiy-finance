'use client';

import { lazy, type ReactNode } from 'react';
import type { GlobeSceneProps } from './globe-scene';
import { ThreeStage, type ThreeSceneProps } from './three-stage';

// The only path to the globe's three/R3F code: its own chunk, fetched after the gate opens.
const GlobeScene = lazy(() => import('./globe-scene'));

export type GlobeStageSceneProps = Omit<GlobeSceneProps, keyof ThreeSceneProps | 'dots'> & {
  dots: GlobeSceneProps['dots'] | undefined;
};

/**
 * The globe's lazy 3D boundary: the 2D map first (and for good without WebGL), the dotted 3D globe
 * once WebGL works, the box is near the viewport and the land dots have loaded.
 */
export function GlobeStage({
  className,
  fallback,
  ...sceneProps
}: GlobeStageSceneProps & { className?: string; fallback: ReactNode }) {
  const { dots } = sceneProps;
  return (
    <ThreeStage
      className={className}
      fallback={fallback}
      scene={(stage) => (dots ? <GlobeScene {...stage} {...sceneProps} dots={dots} /> : null)}
    />
  );
}

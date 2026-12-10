'use client';

import { Float } from '@react-three/drei';
import { ChromeCanvas, CHROME_MATERIAL } from './chrome-canvas';
import { FittedText } from './fitted-text';
import type { ThreeSceneProps } from './three-stage';

/** The landing's chrome "REIY": floats, tilts towards the pointer, spins when flung. */
export default function HeroWordmarkScene(props: ThreeSceneProps) {
  return (
    <ChromeCanvas
      {...props}
      label="Reiy wordmark in chrome"
      snap={2 * Math.PI}
      dragSensitivity={0.01}
      pointerTilt
      camera={{ position: [0, 0, 14], fov: 22 }}
    >
      <Float
        enabled={props.animate}
        speed={1.6}
        rotationIntensity={0.35}
        floatIntensity={0.5}
        floatingRange={[-0.08, 0.08]}
      >
        <FittedText text="REIY" maxWidth={0.74} maxHeight={0.64} depth={0.26} letterSpacing={0.04}>
          <meshStandardMaterial {...CHROME_MATERIAL} roughness={0.18} />
        </FittedText>
      </Float>
    </ChromeCanvas>
  );
}

'use client';

import { ChromeCanvas, CHROME_MATERIAL } from './chrome-canvas';
import { FittedText } from './fitted-text';
import { spinIntro } from './spin';
import type { ThreeSceneProps } from './three-stage';

export interface TokenCoinSceneProps extends ThreeSceneProps {
  symbol: string;
  label: string;
  spinOnMount: boolean;
  interactive: boolean;
}

const RADIUS = 1;
const THICKNESS = 0.16;
const FACE = { width: 1.45, height: 0.9 };

/** A chrome coin with the ticker raised on both faces; sways when idle, spins when flung. */
export default function TokenCoinScene({
  symbol,
  label,
  spinOnMount,
  interactive,
  ...props
}: TokenCoinSceneProps) {
  return (
    <ChromeCanvas
      {...props}
      label={label}
      interactive={interactive}
      snap={Math.PI}
      dragSensitivity={0.025}
      idleSway
      initialSpin={spinOnMount ? spinIntro() : undefined}
      camera={{ position: [0, 0, 4.6], fov: 30 }}
    >
      {/* Tilted up a little: the face catches the top light and the rim shows. */}
      <group rotation-x={-0.3}>
        {/* Body: a short cylinder turned to face the camera. */}
        <mesh rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[RADIUS, RADIUS, THICKNESS, 96, 1]} />
          {/* A dark mirror face under satin letters, which average the light into bright silver. */}
          <meshStandardMaterial {...CHROME_MATERIAL} color="dimgray" roughness={0.2} />
        </mesh>
        <Rim z={THICKNESS / 2} />
        <Rim z={-THICKNESS / 2} />
        <group position-z={THICKNESS / 2}>
          <Ticker symbol={symbol} />
        </group>
        <group position-z={-THICKNESS / 2} rotation-y={Math.PI}>
          <Ticker symbol={symbol} />
        </group>
      </group>
    </ChromeCanvas>
  );
}

function Rim({ z }: { z: number }) {
  return (
    <mesh position-z={z}>
      <torusGeometry args={[RADIUS - 0.06, 0.045, 16, 96]} />
      <meshStandardMaterial {...CHROME_MATERIAL} roughness={0.15} />
    </mesh>
  );
}

function Ticker({ symbol }: { symbol: string }) {
  return (
    <group position-z={0.02}>
      <FittedText text={symbol} box={FACE} maxWidth={0.9} maxHeight={0.42} depth={0.1}>
        <meshStandardMaterial {...CHROME_MATERIAL} roughness={0.5} />
      </FittedText>
    </group>
  );
}

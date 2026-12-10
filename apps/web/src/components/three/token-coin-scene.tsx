'use client';

import { useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { ChromeCanvas, CHROME_MATERIAL } from './chrome-canvas';
import { FittedText } from './fitted-text';
import { spinIntro } from './spin';
import type { ThreeSceneProps } from './three-stage';

export interface TokenCoinSceneProps extends ThreeSceneProps {
  symbol: string;
  /** Logo for the faces, already checked to be on a CORS-safe host; `null` for ticker only. */
  textureUrl: string | null;
  label: string;
  spinOnMount: boolean;
  interactive: boolean;
}

const RADIUS = 1;
const THICKNESS = 0.16;
const FACE = { width: 1.45, height: 0.9 };
/** The logo disc on each face, above the ticker. */
const LOGO = { radius: 0.47, y: 0.19 };
const TICKER_UNDER_LOGO_Y = -0.56;

/**
 * A chrome coin with the ticker raised on both faces; sways when idle, spins when flung. With a
 * logo texture, each face shows the logo in a chrome bezel and the ticker below it.
 */
export default function TokenCoinScene({
  symbol,
  textureUrl,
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
      <CoinBody symbol={symbol} textureUrl={textureUrl} />
    </ChromeCanvas>
  );
}

function CoinBody({ symbol, textureUrl }: { symbol: string; textureUrl: string | null }) {
  const logo = useLogoTexture(textureUrl);
  return (
    // Tilted up a little: the face catches the top light and the rim shows.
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
        <Face symbol={symbol} logo={logo} />
      </group>
      <group position-z={-THICKNESS / 2} rotation-y={Math.PI}>
        <Face symbol={symbol} logo={logo} />
      </group>
    </group>
  );
}

/**
 * Loads the logo as a texture (`crossOrigin: anonymous`). Returns `null` until it loads and for
 * good when it fails (network, CORS, decode), so the face falls back to the ticker alone.
 */
export function useLogoTexture(url: string | null): Texture | null {
  const invalidate = useThree((state) => state.invalidate);
  const [texture, setTexture] = useState<Texture | null>(null);

  useEffect(() => {
    setTexture(null);
    if (url === null) return;
    let alive = true;
    let loaded: Texture | null = null;
    const loader = new TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      url,
      (result) => {
        loaded = result;
        if (!alive) {
          result.dispose();
          return;
        }
        result.colorSpace = SRGBColorSpace;
        result.anisotropy = 4;
        setTexture(result);
        // The canvas renders on demand: draw the new face.
        invalidate();
      },
      undefined,
      () => {
        if (alive) setTexture(null);
      },
    );
    return () => {
      alive = false;
      loaded?.dispose();
    };
  }, [url, invalidate]);

  return texture;
}

function Face({ symbol, logo }: { symbol: string; logo: Texture | null }) {
  if (logo === null) return <Ticker symbol={symbol} />;
  return (
    <>
      <group position-y={LOGO.y}>
        {/* Unlit: the logo keeps its brand colors whatever the chrome reflections do. */}
        <mesh position-z={0.004}>
          <circleGeometry args={[LOGO.radius, 64]} />
          <meshBasicMaterial map={logo} toneMapped={false} />
        </mesh>
        <mesh position-z={0.004}>
          <torusGeometry args={[LOGO.radius + 0.02, 0.028, 12, 64]} />
          <meshStandardMaterial {...CHROME_MATERIAL} roughness={0.15} />
        </mesh>
      </group>
      <group position-y={TICKER_UNDER_LOGO_Y}>
        <Ticker symbol={symbol} maxWidth={0.62} maxHeight={0.2} />
      </group>
    </>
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

function Ticker({
  symbol,
  maxWidth = 0.9,
  maxHeight = 0.42,
}: {
  symbol: string;
  maxWidth?: number;
  maxHeight?: number;
}) {
  return (
    <group position-z={0.02}>
      <FittedText text={symbol} box={FACE} maxWidth={maxWidth} maxHeight={maxHeight} depth={0.1}>
        <meshStandardMaterial {...CHROME_MATERIAL} roughness={0.5} />
      </FittedText>
    </group>
  );
}

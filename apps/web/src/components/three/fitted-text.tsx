'use client';

import { Center, Text3D } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useState, type ReactNode } from 'react';
import { CHROME_FONT_URL } from './font';

interface FittedTextProps {
  text: string;
  /** Largest share of the visible width the text may take. */
  maxWidth: number;
  /** Largest share of the visible height the text may take. */
  maxHeight: number;
  /** Extrusion depth relative to the glyph size. */
  depth?: number;
  letterSpacing?: number;
  /** Use a fixed box (world units) instead of the viewport, e.g. a coin face. */
  box?: { width: number; height: number };
  children: ReactNode;
}

/** Centered, bevelled Text3D scaled to fit the canvas (or a given box), whatever its length. */
export function FittedText({
  text,
  maxWidth,
  maxHeight,
  depth = 0.3,
  letterSpacing = 0,
  box,
  children,
}: FittedTextProps) {
  const viewport = useThree((state) => state.viewport);
  const area = box ?? viewport;
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const scale = size
    ? Math.min((area.width * maxWidth) / size.width, (area.height * maxHeight) / size.height)
    : 0.0001;

  return (
    <group scale={scale}>
      <Center
        onCentered={({ width, height }) =>
          setSize((prev) =>
            prev && prev.width === width && prev.height === height ? prev : { width, height },
          )
        }
      >
        <Text3D
          font={CHROME_FONT_URL}
          size={1}
          height={depth}
          letterSpacing={letterSpacing}
          curveSegments={10}
          bevelEnabled
          bevelSize={0.022}
          bevelThickness={0.04}
          bevelSegments={5}
        >
          {text}
          {children}
        </Text3D>
      </Center>
    </group>
  );
}

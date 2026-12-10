'use client';

import { Environment, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, type RootState } from '@react-three/fiber';
import {
  memo,
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Group } from 'three';
import { cn } from '@/lib/utils';
import {
  applyKey,
  beginDrag,
  dragBy,
  endDrag,
  isSpinSettled,
  REST,
  stepSpin,
  type SpinOptions,
  type SpinState,
} from './spin';
import type { ThreeSceneProps } from './three-stage';

/** Polished chrome (design-system.md §2.3, §6). */
export const CHROME_MATERIAL = { color: 'white', metalness: 1, roughness: 0.2 } as const;

const MAX_TILT = (8 * Math.PI) / 180;

interface ChromeCanvasProps extends ThreeSceneProps {
  /** Accessible name of the focusable 3D object. */
  label: string;
  /** Rest angle period: `2π` front only, `π` front and back. */
  snap: number;
  /** Radians of turn per pixel of horizontal drag. */
  dragSensitivity: number;
  /** Tilt towards the pointer anywhere on the page (at most ±8°). */
  pointerTilt?: boolean;
  /** A slow side-to-side turn while idle. */
  idleSway?: boolean;
  /**
   * False makes it pure decoration: hidden from assistive tech, not focusable, no drag. Use it
   * when the same information is already in the text next to it.
   */
  interactive?: boolean;
  /** Start state, for example a spin on mount. Ignored under reduced motion. */
  initialSpin?: SpinState;
  camera: { position: [number, number, number]; fov: number };
  className?: string;
  children: ReactNode;
}

/**
 * Shared canvas for the chrome objects: a focusable wrapper that turns the object with drag or
 * arrow keys, a transparent canvas (the page's black shows through), studio lighting built from
 * Lightformers (no HDR download), and a frameloop that only runs while something moves.
 */
export function ChromeCanvas({
  animate,
  active,
  smallScreen,
  onReady,
  label,
  snap,
  dragSensitivity,
  pointerTilt = false,
  idleSway = false,
  interactive = true,
  initialSpin,
  camera,
  className,
  children,
}: ChromeCanvasProps) {
  const hintId = useId();
  const options: SpinOptions = { snap, animate };
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const spin = useRef<SpinState>(animate && initialSpin ? initialSpin : REST);
  const tilt = useRef({ yaw: 0, pitch: 0 });
  const lastMove = useRef({ x: 0, t: 0 });
  const invalidate = useRef<() => void>(() => {});
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pointerTilt || !animate) {
      tilt.current = { yaw: 0, pitch: 0 };
      return;
    }
    const onMove = (event: globalThis.PointerEvent) => {
      const box = wrapper.current?.getBoundingClientRect();
      if (!box) return;
      const nx = (event.clientX - (box.left + box.width / 2)) / (window.innerWidth / 2);
      const ny = (event.clientY - (box.top + box.height / 2)) / (window.innerHeight / 2);
      tilt.current = { yaw: clampUnit(nx) * MAX_TILT, pitch: clampUnit(ny) * MAX_TILT };
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [pointerTilt, animate]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    spin.current = beginDrag(spin.current);
    lastMove.current = { x: event.clientX, t: event.timeStamp };
    invalidate.current();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!spin.current.dragging) return;
    const dx = event.clientX - lastMove.current.x;
    const dt = (event.timeStamp - lastMove.current.t) / 1000;
    spin.current = dragBy(spin.current, dx * dragSensitivity, dt);
    lastMove.current = { x: event.clientX, t: event.timeStamp };
    invalidate.current();
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!spin.current.dragging) return;
    spin.current = endDrag(spin.current, options, event.timeStamp - lastMove.current.t);
    invalidate.current();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = applyKey(spin.current, event.key);
    if (!next) return;
    event.preventDefault();
    spin.current = next;
    invalidate.current();
  };

  const handlers = interactive
    ? {
        role: 'group',
        'aria-roledescription': '3D model',
        'aria-label': label,
        'aria-describedby': hintId,
        tabIndex: 0,
        onPointerDown,
        onPointerMove,
        onPointerUp: onPointerEnd,
        onPointerCancel: onPointerEnd,
        onKeyDown,
      }
    : { 'aria-hidden': true };

  return (
    <div
      ref={wrapper}
      {...handlers}
      className={cn(
        'absolute inset-0 rounded-2xl select-none',
        // pan-y keeps vertical page scrolling on touch screens; horizontal drags turn the object.
        interactive
          ? 'cursor-grab touch-pan-y active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
          : 'pointer-events-none',
        className,
      )}
    >
      {interactive && (
        <span id={hintId} className="sr-only">
          Drag, or use the arrow keys, to turn it. Home resets it.
        </span>
      )}
      <Canvas
        aria-hidden
        tabIndex={-1}
        dpr={smallScreen ? [1, 1.5] : [1, 2]}
        frameloop={animate && active ? 'always' : 'demand'}
        gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
        camera={camera}
        onCreated={(state: RootState) => {
          invalidate.current = () => state.invalidate();
        }}
      >
        <ChromeEnvironment />
        <SpinRig
          spin={spin}
          tilt={tilt}
          options={optionsRef}
          sway={idleSway && animate}
          onReady={onReady}
        >
          {children}
        </SpinRig>
      </Canvas>
    </div>
  );
}

/**
 * Studio light from emissive strips rendered once into a cube map: long horizontal bands give
 * the white and grey reflections of the Colossus chrome type, on a black environment. Some strips
 * are tinted steel blue so the chrome matches the cool-neutral palette (globals.css `--glow`).
 */
const COOL_WHITE = '#e3ebf7';
const STEEL = '#93a8c4';
const ChromeEnvironment = memo(function ChromeEnvironment() {
  return (
    <Environment resolution={256} frames={1}>
      <Lightformer
        form="rect"
        intensity={4}
        color={COOL_WHITE}
        position={[0, 5, 2]}
        scale={[12, 1.2, 1]}
      />
      <Lightformer
        form="rect"
        intensity={3}
        color={COOL_WHITE}
        position={[0, 1.4, 6]}
        scale={[10, 0.35, 1]}
      />
      <Lightformer
        form="rect"
        intensity={1.2}
        color={STEEL}
        position={[0, -2.2, 6]}
        scale={[10, 0.2, 1]}
      />
      <Lightformer
        form="rect"
        intensity={2.5}
        color={COOL_WHITE}
        position={[-6, 0.5, 1]}
        scale={[0.6, 6, 1]}
      />
      <Lightformer
        form="rect"
        intensity={1.5}
        color={STEEL}
        position={[6, -0.5, 1]}
        scale={[0.6, 6, 1]}
      />
      <Lightformer form="ring" intensity={0.8} color={STEEL} position={[0, 0, -7]} scale={6} />
    </Environment>
  );
});

interface SpinRigProps {
  spin: React.RefObject<SpinState>;
  tilt: React.RefObject<{ yaw: number; pitch: number }>;
  options: React.RefObject<SpinOptions>;
  sway: boolean;
  onReady: () => void;
  children: ReactNode;
}

function SpinRig({ spin, tilt, options, sway, onReady, children }: SpinRigProps) {
  const group = useRef<Group>(null);
  const shownTilt = useRef({ yaw: 0, pitch: 0 });
  const swayTime = useRef(0);
  const reported = useRef(false);

  useFrame((state, rawDelta) => {
    const node = group.current;
    if (!node) return;
    // A long pause (hidden tab, offscreen) must not turn into one huge step.
    const dt = Math.min(rawDelta, 0.1);
    const opts = options.current;
    spin.current = stepSpin(spin.current, dt, opts);

    const ease = opts.animate ? 1 - Math.exp(-4 * dt) : 1;
    shownTilt.current = {
      yaw: shownTilt.current.yaw + (tilt.current.yaw - shownTilt.current.yaw) * ease,
      pitch: shownTilt.current.pitch + (tilt.current.pitch - shownTilt.current.pitch) * ease,
    };
    if (sway && !spin.current.dragging) swayTime.current += dt;
    const swayYaw = sway ? Math.sin(swayTime.current * 0.6) * 0.32 : 0;

    node.rotation.set(
      spin.current.pitch + shownTilt.current.pitch,
      spin.current.yaw + shownTilt.current.yaw + swayYaw,
      0,
    );
    // In demand mode, keep asking for frames until the motion has settled.
    if (!isSpinSettled(spin.current)) state.invalidate();
    if (!reported.current) {
      reported.current = true;
      onReady();
    }
  });

  return <group ref={group}>{children}</group>;
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

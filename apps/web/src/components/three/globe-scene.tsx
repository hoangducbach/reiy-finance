'use client';

import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Object3D,
  PerspectiveCamera,
  Vector3,
  type Group,
  type InstancedMesh,
  type ShaderMaterial,
} from 'three';
import type { GlobeDots } from '@/features/globe/dots';
import { greatCircleArc, latLngToVec3, rotate, type Vec3 } from '@/features/globe/geo';
import { SOLANA_NODE } from '@/features/globe/hq-locations';
import {
  beginGlobeDrag,
  dragGlobe,
  endGlobeDrag,
  focusGlobe,
  initialMotion,
  isGlobeSettled,
  stepGlobe,
  type GlobeMotion,
} from '@/features/globe/motion';
import { pickPin, type ProjectedPin } from '@/features/globe/pick';
import type { ThreeSceneProps } from './three-stage';

/** `hot`: the asset has a live command. `alert`: a safety alert (the one signal colour). */
export type GlobePinTone = 'base' | 'hot' | 'alert';

export interface GlobePin {
  id: string;
  lat: number;
  lng: number;
  tone: GlobePinTone;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

/** Called after every frame with the active pin and the Solana node in canvas CSS pixels. */
export interface GlobeFrame {
  active: ScreenPoint | null;
  solana: ScreenPoint;
}

export interface GlobeSceneProps extends ThreeSceneProps {
  dots: GlobeDots;
  pins: readonly GlobePin[];
  /** Hovered or selected pin: brighter, larger, its arc lit. */
  activeId: string | null;
  /** Turn the globe to this pin; a new `nonce` turns again to the same pin. */
  focus: { id: string; nonce: number } | null;
  onHover: (id: string | null) => void;
  onPick: (id: string | null) => void;
  onFrame: (frame: GlobeFrame) => void;
}

/**
 * Colours of the scene, matched to the tokens in globals.css (three cannot read OKLCH custom
 * properties): the sphere sits between `--background` and `--card`, land is a dimmed
 * `--muted-foreground`, light is `--glow`, pins are `--foreground`, alerts `--warning`.
 */
const COLORS = {
  sphere: '#0b0e13',
  land: '#8d99a9',
  glow: '#b4c6db',
  pin: '#f3f5f8',
  pinBase: '#aebbcb',
  alert: '#fbbf24',
} as const;

const CAMERA_Z = 3.9;
const PIN_RADIUS = 1.008;
const ARC_SEGMENTS = 48;
/** A sphere point faces the camera when `z > 1 / CAMERA_Z`; the margin hides pins at the limb. */
const VISIBLE_Z = 1 / CAMERA_Z + 0.04;
const HIT_RADIUS = { mouse: 16, touch: 24 } as const;
const DRAG_THRESHOLD = 4;
const DRAG_SPEED = 0.005;
const FOV = 34;
/** Land dot diameter in world units (the dots sit about 0.023 apart). */
const DOT_SIZE = 0.0105;

export default function GlobeScene(props: GlobeSceneProps) {
  const { animate, active, smallScreen, onHover, onPick } = props;
  const motion = useRef<GlobeMotion>(initialMotion());
  const projected = useRef<ProjectedPin[]>([]);
  const invalidate = useRef<() => void>(() => {});
  const pointer = useRef<{
    id: number | null;
    startX: number;
    startY: number;
    x: number;
    y: number;
    t: number;
    dragged: boolean;
  }>({ id: null, startX: 0, startY: 0, x: 0, y: 0, t: 0, dragged: false });
  const hovered = useRef<string | null>(null);

  const setHover = (id: string | null) => {
    if (hovered.current === id) return;
    hovered.current = id;
    // Pause at once; the turn resumes only when the card closes (`activeId` back to null).
    if (id !== null) motion.current = { ...motion.current, hovering: true };
    onHover(id);
    invalidate.current();
  };

  const localPoint = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { x, y } = localPoint(event);
    pointer.current = {
      id: event.pointerId,
      startX: x,
      startY: y,
      x,
      y,
      t: event.timeStamp,
      dragged: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { x, y } = localPoint(event);
    const p = pointer.current;
    if (p.id !== event.pointerId) {
      // Not pressed: hover. Touch has no hover; a tap picks on release.
      if (event.pointerType === 'mouse') {
        setHover(pickPin(projected.current, x, y, HIT_RADIUS.mouse));
      }
      return;
    }
    if (!p.dragged && Math.hypot(x - p.startX, y - p.startY) < DRAG_THRESHOLD) return;
    if (!p.dragged) {
      p.dragged = true;
      motion.current = beginGlobeDrag(motion.current);
      setHover(null);
    }
    const dt = (event.timeStamp - p.t) / 1000;
    motion.current = dragGlobe(motion.current, (x - p.x) * DRAG_SPEED, (y - p.y) * DRAG_SPEED, dt);
    p.x = x;
    p.y = y;
    p.t = event.timeStamp;
    invalidate.current();
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const p = pointer.current;
    if (p.id !== event.pointerId) return;
    p.id = null;
    if (p.dragged) {
      motion.current = endGlobeDrag(motion.current, animate, event.timeStamp - p.t);
    } else if (event.type === 'pointerup') {
      const { x, y } = localPoint(event);
      const radius = event.pointerType === 'mouse' ? HIT_RADIUS.mouse : HIT_RADIUS.touch;
      onPick(pickPin(projected.current, x, y, radius));
    }
    invalidate.current();
  };

  return (
    <div
      className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') setHover(null);
      }}
    >
      <Canvas
        aria-hidden
        tabIndex={-1}
        dpr={smallScreen ? [1, 1.5] : [1, 2]}
        frameloop={animate && active ? 'always' : 'demand'}
        gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
        camera={{ position: [0, 0, CAMERA_Z], fov: FOV, near: 0.1, far: 20 }}
        onCreated={(state: RootState) => {
          invalidate.current = () => state.invalidate();
        }}
      >
        <GlobeContents {...props} motion={motion} projected={projected} />
      </Canvas>
    </div>
  );
}

interface ContentsProps extends GlobeSceneProps {
  motion: React.RefObject<GlobeMotion>;
  projected: React.RefObject<ProjectedPin[]>;
}

function GlobeContents({
  animate,
  onReady,
  dots,
  pins,
  activeId,
  focus,
  onFrame,
  motion,
  projected,
}: ContentsProps) {
  const group = useRef<Group>(null);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const reported = useRef(false);
  const time = useRef(0);
  const scratch = useMemo(() => new Vector3(), []);

  const pinVectors = useMemo(
    () => pins.map((pin) => latLngToVec3(pin.lat, pin.lng, PIN_RADIUS)),
    [pins],
  );
  const solanaVector = useMemo(
    () => latLngToVec3(SOLANA_NODE.lat, SOLANA_NODE.lng, PIN_RADIUS),
    [],
  );
  const activeIndex = pins.findIndex((pin) => pin.id === activeId);

  // A new focus request turns the globe; the latest pins give its coordinates.
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  useEffect(() => {
    if (!focus) return;
    const pin = pinsRef.current.find((item) => item.id === focus.id);
    if (!pin) return;
    motion.current = focusGlobe(motion.current, pin.lat, pin.lng, animate);
    invalidate();
  }, [focus, animate, motion, invalidate]);

  // Redraw on-demand canvases when what is highlighted changes. While a card is open (hovered,
  // or the pointer is on the card) the idle turn pauses, so the card does not drift away.
  useEffect(() => {
    motion.current = { ...motion.current, hovering: activeId !== null };
    invalidate();
  }, [activeId, pins, invalidate, motion]);

  // The field of view is vertical: on a box taller than wide, zoom out so the globe fits the
  // width too. Its diameter is then about 0.87 of the box's shorter side.
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    camera.zoom = Math.min(1, size.width / Math.max(1, size.height));
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, invalidate]);

  const materials = useRef<ShaderMaterial[]>([]);
  const registerMaterial = (material: ShaderMaterial | null) => {
    if (material && !materials.current.includes(material)) materials.current.push(material);
  };

  useFrame((state, rawDelta) => {
    const node = group.current;
    if (!node) return;
    // A long pause (hidden tab, offscreen) must not become one huge step.
    const dt = Math.min(rawDelta, 0.1);
    motion.current = stepGlobe(motion.current, dt, animate);
    const orientation = { yaw: motion.current.yaw, pitch: motion.current.pitch };
    node.rotation.set(orientation.pitch, orientation.yaw, 0);

    if (animate) time.current += dt;
    const zoom = camera instanceof PerspectiveCamera ? camera.zoom : 1;
    const pixelsPerUnit =
      (state.size.height * state.viewport.dpr * zoom) / (2 * Math.tan(((FOV / 2) * Math.PI) / 180));
    for (const material of materials.current) {
      const uniforms = material.uniforms;
      if (uniforms.uTime) uniforms.uTime.value = time.current;
      // Device pixels per world unit at distance 1: point sizes follow the canvas, not the screen.
      if (uniforms.uScale) uniforms.uScale.value = pixelsPerUnit;
    }

    const toScreen = (vector: Vec3, id: string): ProjectedPin => {
      const turned = rotate(vector, orientation);
      scratch.set(turned[0], turned[1], turned[2]).project(camera);
      return {
        id,
        x: ((scratch.x + 1) / 2) * size.width,
        y: ((1 - scratch.y) / 2) * size.height,
        visible: turned[2] > VISIBLE_Z,
      };
    };
    const screen = pins.map((pin, i) => toScreen(pinVectors[i] ?? [0, 0, 1], pin.id));
    projected.current = screen;
    onFrame({
      active: activeIndex >= 0 ? (screen[activeIndex] ?? null) : null,
      solana: toScreen(solanaVector, 'solana'),
    });

    if (!isGlobeSettled(motion.current, animate)) state.invalidate();
    if (!reported.current) {
      reported.current = true;
      onReady();
    }
  });

  const sphereUniforms = useMemo(
    () => ({
      uColor: { value: new Color(COLORS.sphere) },
      uRim: { value: new Color(COLORS.glow) },
    }),
    [],
  );
  const atmosphereUniforms = useMemo(() => ({ uColor: { value: new Color(COLORS.glow) } }), []);

  return (
    <group ref={group}>
      <mesh renderOrder={0}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial
          ref={registerMaterial}
          vertexShader={SPHERE_VERTEX}
          fragmentShader={SPHERE_FRAGMENT}
          uniforms={sphereUniforms}
        />
      </mesh>
      <LandDots dots={dots} registerMaterial={registerMaterial} />
      <Arcs
        from={pinVectors}
        to={solanaVector}
        activeIndex={activeIndex}
        animate={animate}
        registerMaterial={registerMaterial}
      />
      <Pins pins={pins} vectors={pinVectors} activeIndex={activeIndex} />
      <Halos
        pins={pins}
        vectors={pinVectors}
        solana={solanaVector}
        activeIndex={activeIndex}
        animate={animate}
        registerMaterial={registerMaterial}
      />
      <mesh renderOrder={5}>
        <sphereGeometry args={[1.16, 48, 32]} />
        <shaderMaterial
          vertexShader={ATMOSPHERE_VERTEX}
          fragmentShader={ATMOSPHERE_FRAGMENT}
          side={BackSide}
          blending={AdditiveBlending}
          transparent
          depthWrite={false}
          uniforms={atmosphereUniforms}
        />
      </mesh>
    </group>
  );
}

type Register = (material: ShaderMaterial | null) => void;

/** Every land dot in one draw call: round points, faded towards the limb. */
function LandDots({ dots, registerMaterial }: { dots: GlobeDots; registerMaterial: Register }) {
  const geometry = useMemo(() => {
    const positions = new Float32Array(dots.count * 3);
    for (let i = 0; i < dots.count; i += 1) {
      const [x, y, z] = latLngToVec3(dots.latLng[i * 2] ?? 0, dots.latLng[i * 2 + 1] ?? 0, 1.003);
      positions.set([x, y, z], i * 3);
    }
    const result = new BufferGeometry();
    result.setAttribute('position', new Float32BufferAttribute(positions, 3));
    return result;
  }, [dots]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({
      uColor: { value: new Color(COLORS.land) },
      uSize: { value: DOT_SIZE },
      uScale: { value: 1000 },
    }),
    [],
  );

  return (
    <points geometry={geometry} renderOrder={1}>
      <shaderMaterial
        ref={registerMaterial}
        vertexShader={DOT_VERTEX}
        fragmentShader={DOT_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
      />
    </points>
  );
}

/** Great-circle arcs from every pin to the Solana node, in one draw call. */
function Arcs({
  from,
  to,
  activeIndex,
  animate,
  registerMaterial,
}: {
  from: readonly Vec3[];
  to: Vec3;
  activeIndex: number;
  animate: boolean;
  registerMaterial: Register;
}) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const progress: number[] = [];
    const arcIndex: number[] = [];
    from.forEach((start, index) => {
      const unit = (v: Vec3): Vec3 => {
        const length = Math.hypot(v[0], v[1], v[2]);
        return [v[0] / length, v[1] / length, v[2] / length];
      };
      const points = greatCircleArc(unit(start), unit(to), ARC_SEGMENTS, 0.14);
      for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i];
        const b = points[i + 1];
        if (!a || !b) continue;
        positions.push(...a, ...b);
        progress.push(i / ARC_SEGMENTS, (i + 1) / ARC_SEGMENTS);
        arcIndex.push(index, index);
      }
    });
    const result = new BufferGeometry();
    result.setAttribute('position', new Float32BufferAttribute(positions, 3));
    result.setAttribute('aT', new Float32BufferAttribute(progress, 1));
    result.setAttribute('aArc', new Float32BufferAttribute(arcIndex, 1));
    return result;
  }, [from, to]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({
      uColor: { value: new Color(COLORS.glow) },
      uTime: { value: 0 },
      uAnimate: { value: 0 },
      uActive: { value: -1 },
    }),
    [],
  );
  uniforms.uAnimate.value = animate ? 1 : 0;
  uniforms.uActive.value = activeIndex;

  if (from.length === 0) return null;
  return (
    <lineSegments geometry={geometry} renderOrder={2}>
      <shaderMaterial
        ref={registerMaterial}
        vertexShader={ARC_VERTEX}
        fragmentShader={ARC_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </lineSegments>
  );
}

const PIN_COLOR: Record<GlobePinTone, Color> = {
  base: new Color(COLORS.pinBase),
  hot: new Color(COLORS.pin),
  alert: new Color(COLORS.alert),
};

/** The pin heads: one instanced mesh. */
function Pins({
  pins,
  vectors,
  activeIndex,
}: {
  pins: readonly GlobePin[];
  vectors: readonly Vec3[];
  activeIndex: number;
}) {
  const mesh = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);

  useLayoutEffect(() => {
    const node = mesh.current;
    if (!node) return;
    pins.forEach((pin, i) => {
      const [x, y, z] = vectors[i] ?? [0, 0, 1];
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(i === activeIndex ? 1.7 : pin.tone === 'base' ? 0.85 : 1.1);
      dummy.updateMatrix();
      node.setMatrixAt(i, dummy.matrix);
      node.setColorAt(i, PIN_COLOR[pin.tone]);
    });
    node.count = pins.length;
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
  }, [pins, vectors, activeIndex, dummy]);

  if (pins.length === 0) return null;
  return (
    <instancedMesh
      // A new length needs a new buffer.
      key={pins.length}
      ref={mesh}
      args={[undefined, undefined, pins.length]}
      renderOrder={3}
    >
      <sphereGeometry args={[0.011, 12, 8]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

/** Soft light around each pin and the Solana node, additive, one draw call. */
function Halos({
  pins,
  vectors,
  solana,
  activeIndex,
  animate,
  registerMaterial,
}: {
  pins: readonly GlobePin[];
  vectors: readonly Vec3[];
  solana: Vec3;
  activeIndex: number;
  animate: boolean;
  registerMaterial: Register;
}) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const colors: number[] = [];
    const sizes: number[] = [];
    const pulse: number[] = [];
    pins.forEach((pin, i) => {
      positions.push(...(vectors[i] ?? [0, 0, 1]));
      const color = PIN_COLOR[pin.tone];
      colors.push(color.r, color.g, color.b);
      const strong = i === activeIndex;
      sizes.push(strong ? 0.11 : pin.tone === 'base' ? 0.038 : 0.06);
      pulse.push(strong ? 1 : 0);
    });
    positions.push(...solana);
    const glow = new Color(COLORS.glow);
    colors.push(glow.r, glow.g, glow.b);
    sizes.push(0.09);
    pulse.push(0);
    const result = new BufferGeometry();
    result.setAttribute('position', new Float32BufferAttribute(positions, 3));
    result.setAttribute('aColor', new Float32BufferAttribute(colors, 3));
    result.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
    result.setAttribute('aPulse', new Float32BufferAttribute(pulse, 1));
    return result;
  }, [pins, vectors, solana, activeIndex]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uAnimate: { value: 0 }, uScale: { value: 1000 } }),
    [],
  );
  uniforms.uAnimate.value = animate ? 1 : 0;

  return (
    <points geometry={geometry} renderOrder={4}>
      <shaderMaterial
        ref={registerMaterial}
        vertexShader={HALO_VERTEX}
        fragmentShader={HALO_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  );
}

/* Shaders. Plain GLSL: no textures, no post-processing. */

const SPHERE_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const SPHERE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uRim;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float facing = clamp(dot(vNormal, vView), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  // A faint key light from the upper left, like the landing's top glow.
  float key = clamp(dot(vNormal, normalize(vec3(-0.5, 0.7, 0.6))), 0.0, 1.0);
  vec3 color = uColor + uRim * (rim * 0.22 + key * 0.025);
  gl_FragColor = vec4(color, 1.0);
}`;

const DOT_VERTEX = /* glsl */ `
uniform float uSize;
uniform float uScale;
varying float vFacing;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 normal = normalize(normalMatrix * position);
  vFacing = dot(normal, normalize(-mv.xyz));
  gl_PointSize = uSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const DOT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vFacing;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float edge = 1.0 - smoothstep(0.32, 0.5, d);
  float limb = smoothstep(0.0, 0.45, vFacing);
  gl_FragColor = vec4(uColor, edge * limb * 0.9);
}`;

const ARC_VERTEX = /* glsl */ `
attribute float aT;
attribute float aArc;
varying float vT;
varying float vArc;
varying float vFacing;
void main() {
  vT = aT;
  vArc = aArc;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFacing = dot(normalize(normalMatrix * position), normalize(-mv.xyz));
  gl_Position = projectionMatrix * mv;
}`;

const ARC_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAnimate;
uniform float uActive;
varying float vT;
varying float vArc;
varying float vFacing;
void main() {
  float isActive = 1.0 - step(0.5, abs(vArc - uActive));
  float base = 0.08 + 0.32 * isActive;
  // A short bright trail that travels from the pin to Solana.
  float head = fract(uTime * 0.16 + fract(vArc * 0.618));
  float behind = head - vT;
  float trail = step(0.0, behind) * (1.0 - smoothstep(0.0, 0.2, behind));
  float ends = smoothstep(0.0, 0.05, vT) * (1.0 - smoothstep(0.95, 1.0, vT));
  // The far side of an arc fades out instead of tangling over the limb.
  float side = smoothstep(-0.1, 0.3, vFacing);
  float alpha = (base + uAnimate * trail * (0.35 + 0.4 * isActive)) * ends * side;
  gl_FragColor = vec4(uColor, alpha);
}`;

const HALO_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aPulse;
uniform float uTime;
uniform float uAnimate;
uniform float uScale;
varying vec3 vColor;
varying float vFacing;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 normal = normalize(normalMatrix * position);
  vFacing = dot(normal, normalize(-mv.xyz));
  vColor = aColor;
  float pulse = 1.0 + aPulse * uAnimate * 0.18 * sin(uTime * 2.4);
  gl_PointSize = aSize * pulse * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const HALO_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vFacing;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float glow = pow(1.0 - d, 2.2);
  float limb = smoothstep(0.1, 0.4, vFacing);
  gl_FragColor = vec4(vColor, glow * limb * 0.55);
}`;

const ATMOSPHERE_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

// Seen from inside (back faces): brightest just outside the globe's edge, gone at the shell's edge.
const ATMOSPHERE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float depth = clamp(-dot(vNormal, vView), 0.0, 1.0);
  float glow = pow(smoothstep(0.0, 0.52, depth), 2.4);
  gl_FragColor = vec4(uColor, glow * 0.24);
}`;

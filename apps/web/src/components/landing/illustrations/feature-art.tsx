'use client';

import { circle, Dot, Draw, LineArt, Pulse, roundRect, Swing, Travel } from './line-art';

/**
 * The landing's line drawings (design-system.md §7, "Landing"): thin geometric strokes in the
 * text color, one steel `--glow` accent each, drawn on view. View boxes are close to the size the
 * drawings show at, so strokes stay about 1.25 px. All decorative (`aria-hidden`).
 */

interface ArtProps {
  className?: string;
}

/** Evenly spaced tick marks on an arc around (cx, cy), from `from` to `to` degrees. */
function arcTicks(
  cx: number,
  cy: number,
  r: number,
  len: number,
  from: number,
  to: number,
  n: number,
) {
  let d = '';
  for (let i = 0; i < n; i += 1) {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    const x1 = cx + Math.cos(a) * r;
    const y1 = cy - Math.sin(a) * r;
    const x2 = cx + Math.cos(a) * (r - len);
    const y2 = cy - Math.sin(a) * (r - len);
    d += `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  return d;
}

/** Commands: a price dipping under the NYSE close (dashed) becomes a card with one action. */
export function CommandsArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 640 320" className={className}>
      <Draw
        d="M40 50V290M90 50V290M140 50V290M190 50V290M240 50V290M290 50V290M340 50V290"
        tone="faint"
      />
      <Draw d="M24 150H372" dashed tone="base" order={1} />
      <Draw
        d="M24 116C64 104 86 132 116 124S166 92 198 110S246 172 280 184S332 146 372 156"
        tone="strong"
        order={2}
        width={1.5}
      />
      <Travel
        d="M24 116C64 104 86 132 116 124S166 92 198 110S246 172 280 184S332 146 372 156"
        order={2}
        duration={5}
      />
      <Draw d={circle(280, 184, 11)} glow order={5} />
      <Pulse cx={280} cy={184} r={11} order={5} />
      <Dot cx={280} cy={184} r={3.5} glow order={5} />
      <Draw d="M291 186C330 194 352 212 398 214" tone="base" order={6} />
      <Draw d={roundRect(428, 52, 184, 58, 12)} tone="faint" order={3} />
      <Draw d={roundRect(414, 98, 198, 66, 13)} tone="faint" order={4} />
      <Draw d={roundRect(398, 160, 222, 104, 14)} tone="strong" order={6} />
      <Draw d={circle(426, 194, 11)} tone="base" order={7} />
      <Draw d="M448 188H572" tone="strong" order={8} />
      <Draw d="M448 202H528" tone="faint" order={8} />
      <Draw d="M416 240H492" tone="faint" order={9} />
      <Draw d={roundRect(530, 228, 74, 24, 12)} glow order={9} />
      <Travel d="M291 186C330 194 352 212 398 214" order={6} duration={2.4} r={2} />
    </LineArt>
  );
}

/** Best token: two routes from your dollars; the chosen one lands more shares. */
export function BestTokenArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 300 130" className={className}>
      <Draw d={circle(36, 65, 8)} tone="strong" />
      <Draw d="M44 65C88 65 96 34 146 34H184" tone="strong" order={1} />
      <Draw d="M44 65C88 65 96 96 146 96H190" dashed tone="base" order={1} />
      <Travel d="M44 65C88 65 96 34 146 34H184" order={1} duration={2.6} r={2} />
      <Draw d={circle(200, 34, 15)} glow order={3} />
      <Pulse cx={200} cy={34} r={15} order={3} />
      <Draw d="M193 34l5 5 9-9" tone="strong" order={4} />
      <Draw d={circle(200, 96, 10)} tone="faint" order={3} />
      <Draw d="M232 24V44M242 19V49M252 14V54M262 9V59" tone="strong" order={5} />
      <Draw d="M226 91V101M234 88V104" tone="faint" order={5} />
    </LineArt>
  );
}

/** Gasless: a fuel gauge resting on zero. */
export function GaslessArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 300 130" className={className}>
      <Draw d="M68 116A82 82 0 0 1 232 116" tone="strong" />
      <Draw d="M90 116A60 60 0 0 1 210 116" tone="faint" order={1} />
      <Draw d={arcTicks(150, 116, 82, 9, 0, 180, 13)} tone="base" order={2} />
      {/* The needle twitches off zero and falls back: the gas cost stays at 0. */}
      <Swing ox={150} oy={116} angle={9} order={4}>
        <Draw d="M150 116L84 104" glow order={4} width={1.5} />
      </Swing>
      <Dot cx={150} cy={116} r={3.5} glow order={4} />
      <Draw d={circle(50, 92, 9)} tone="strong" order={5} />
    </LineArt>
  );
}

/** Safety: a shield read by four checks before the signature. */
export function SafetyArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 300 130" className={className}>
      <Draw d="M150 12L194 28V60C194 90 174 108 150 118C126 108 106 90 106 60V28Z" tone="strong" />
      <Draw d="M48 64H252" dashed tone="faint" order={1} />
      <Draw d="M66 38H106M66 90H112M234 38H194M234 90H188" tone="base" order={2} />
      <Dot cx={62} cy={38} order={3} />
      <Dot cx={62} cy={90} order={3} />
      <Dot cx={238} cy={38} order={3} />
      <Dot cx={238} cy={90} order={3} />
      <Draw d="M135 63l10 10 21-21" glow order={4} width={1.5} />
      {/* A read sweeping across the mint, then the four checks again. */}
      <Travel d="M48 64H252" order={1} duration={3.2} r={2} />
      <Pulse cx={150} cy={64} r={26} order={4} />
    </LineArt>
  );
}

/** Pushed: a source broadcasting straight to the screen. */
export function PushedArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 300 130" className={className}>
      <Dot cx={52} cy={65} r={4} glow />
      <Draw d="M52 47A18 18 0 0 1 52 83" tone="strong" order={1} />
      <Draw d="M52 33A32 32 0 0 1 52 97" tone="base" order={2} />
      <Draw d="M52 19A46 46 0 0 1 52 111" tone="faint" order={3} />
      <Draw d="M112 65H176M170 59l7 6-7 6" tone="strong" order={3} />
      <Draw d={roundRect(190, 26, 92, 78, 10)} tone="strong" order={4} />
      <Draw d="M202 84L220 70L234 76L252 52L270 58" glow order={6} />
      <Pulse cx={52} cy={65} r={18} order={1} />
      <Travel d="M112 65H176" order={3} duration={1.4} r={2} />
    </LineArt>
  );
}

/** Blink: a command card inside a post, shared out to the network. */
export function BlinkArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 300 130" className={className}>
      <Draw d={roundRect(32, 16, 148, 98, 12)} tone="faint" />
      <Draw d={circle(52, 36, 7)} tone="base" order={1} />
      <Draw d="M66 33H120M66 41H100" tone="faint" order={1} />
      <Draw d={roundRect(46, 56, 120, 44, 9)} tone="strong" order={2} />
      <Draw d="M58 70H110" tone="base" order={3} />
      <Draw d={roundRect(58, 80, 54, 12, 6)} glow order={4} />
      <Draw d="M180 65C212 65 220 36 250 36M180 65C212 65 220 94 250 94" tone="base" order={4} />
      <Draw d={circle(258, 36, 8)} tone="strong" order={5} />
      <Draw d={circle(258, 94, 8)} tone="strong" order={5} />
      <Travel
        d="M166 78C186 72 200 65 212 60C224 52 232 36 250 36"
        order={4}
        duration={2.2}
        r={2}
      />
      <Travel
        d="M166 78C186 72 200 65 212 70C224 78 232 94 250 94"
        order={4}
        duration={2.8}
        r={2}
      />
    </LineArt>
  );
}

/** Step 1: one command picked from the list. */
export function PickArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 160 88" className={className}>
      <Draw d={roundRect(12, 8, 112, 20, 6)} tone="faint" />
      <Draw d={roundRect(12, 34, 112, 20, 6)} glow order={1} />
      <Draw d={roundRect(12, 60, 112, 20, 6)} tone="faint" order={2} />
      <Draw d="M24 44H80" tone="strong" order={2} />
      <Draw d="M116 46l26 10-11 3-4 11z" tone="strong" order={3} />
    </LineArt>
  );
}

/** Step 2: the order, line by line, each one checked. */
export function ReviewArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 160 88" className={className}>
      <Draw d={roundRect(30, 4, 100, 80, 10)} tone="strong" />
      <Draw d="M46 24l4 4 7-7M46 44l4 4 7-7M46 64l4 4 7-7" glow order={2} />
      <Draw d="M66 25H112M66 45H104M66 65H108" tone="base" order={1} />
    </LineArt>
  );
}

/** Step 3: a signature, sent. */
export function SignArt({ className }: ArtProps) {
  return (
    <LineArt viewBox="0 0 160 88" className={className}>
      <Draw d={roundRect(16, 14, 104, 64, 10)} tone="strong" />
      <Draw d="M96 38H120V54H96a8 8 0 0 1 0-16z" tone="base" order={1} />
      <Draw d="M28 62C36 48 42 46 46 56S56 66 62 52S72 44 78 58" glow order={2} width={1.5} />
      <Draw d="M128 46H148M142 40l7 6-7 6" tone="strong" order={3} />
    </LineArt>
  );
}

/** A rectangle in the globe box's CSS pixels, from its top-left corner. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HudSide = 'above' | 'below';

export interface HudPlacement {
  /** The card's top-left corner. */
  x: number;
  y: number;
  side: HudSide;
  /** Where the caret's tip sits along the card's width, so it points at the pin. */
  caretX: number;
}

export interface HudPlacementInput {
  /** The pin, projected to the box. */
  anchor: { x: number; y: number };
  card: { width: number; height: number };
  bounds: { width: number; height: number };
  /** Glass panels that float over the globe: the card avoids them where it can. */
  avoid?: readonly Rect[];
  /** Space between the pin and the card's edge; the caret fills part of it. */
  gap?: number;
  /** Margin kept from the box's edges and from panels. */
  edge?: number;
}

/** Pin to card edge: room for the caret and the cursor's hotspot, so neither is covered. */
export const HUD_GAP = 16;
export const HUD_EDGE = 8;
/** The caret stays this far from the card's corners (its rounded radius plus half the caret). */
export const CARET_INSET = 22;

/**
 * Where the HUD card goes for a pin: above it, centred, with a caret pointing down at the pin,
 * so the pin and the pointer stay visible. It flips below when there is no room above, stays
 * inside the box, and moves sideways off the glass panels while the caret can still reach the
 * pin. When nothing fits, the first candidate wins, clamped into the box.
 */
export function placeHudCard({
  anchor,
  card,
  bounds,
  avoid = [],
  gap = HUD_GAP,
  edge = HUD_EDGE,
}: HudPlacementInput): HudPlacement {
  const fitsAbove = anchor.y - gap - card.height >= edge;
  const fitsBelow = anchor.y + gap + card.height <= bounds.height - edge;
  const sides: HudSide[] = fitsAbove || !fitsBelow ? ['above', 'below'] : ['below', 'above'];

  // The card must keep the pin within its width (minus the corners) for the caret to reach it.
  const minX = Math.max(edge, anchor.x - card.width + CARET_INSET);
  const maxX = Math.min(bounds.width - card.width - edge, anchor.x - CARET_INSET);
  const clampX = (x: number) =>
    minX <= maxX ? clamp(x, minX, maxX) : clamp(x, edge, bounds.width - card.width - edge);

  let fallback: HudPlacement | null = null;
  for (const side of sides) {
    const fits = side === 'above' ? fitsAbove : fitsBelow;
    const rawY = side === 'above' ? anchor.y - gap - card.height : anchor.y + gap;
    const y = clamp(rawY, edge, bounds.height - card.height - edge);
    const centred = clampX(anchor.x - card.width / 2);
    const xs = [centred];
    for (const panel of avoid) {
      if (!overlaps({ x: centred, y, ...card }, panel)) continue;
      xs.push(panel.x + panel.width + edge, panel.x - card.width - edge);
    }
    for (const candidate of xs) {
      // Shifts that would detach the card from its pin or leave the box are not options.
      if (candidate !== centred && (candidate < minX || candidate > maxX)) continue;
      const placement = {
        x: candidate,
        y,
        side,
        caretX: clamp(anchor.x - candidate, CARET_INSET, card.width - CARET_INSET),
      };
      fallback ??= placement;
      if (fits && !avoid.some((panel) => overlaps({ x: candidate, y, ...card }, panel))) {
        return placement;
      }
    }
  }
  // `sides` is never empty, so the loop always sets a fallback.
  return fallback as HudPlacement;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * One step of the card following its pin: an exponential ease towards the target, frame-rate
 * independent. `rate` is per second; a higher rate follows more tightly.
 */
export function followStep(current: number, target: number, dt: number, rate: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** A pin projected to the canvas, in CSS pixels from its top-left corner. */
export interface ProjectedPin {
  id: string;
  x: number;
  y: number;
  /** On the near side of the globe (behind-the-globe pins cannot be hovered or clicked). */
  visible: boolean;
}

/** The visible pin nearest to the pointer within `radius` CSS pixels, or null. */
export function pickPin(
  pins: readonly ProjectedPin[],
  x: number,
  y: number,
  radius: number,
): string | null {
  let best: string | null = null;
  let bestDistance = radius * radius;
  for (const pin of pins) {
    if (!pin.visible) continue;
    const distance = (pin.x - x) ** 2 + (pin.y - y) ** 2;
    if (distance <= bestDistance) {
      best = pin.id;
      bestDistance = distance;
    }
  }
  return best;
}

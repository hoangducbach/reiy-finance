import { describe, expect, it } from 'vitest';
import { CARET_INSET, followStep, HUD_EDGE, HUD_GAP, placeHudCard } from './hud-placement';

const card = { width: 280, height: 220 };
const bounds = { width: 1440, height: 836 };

describe('placeHudCard', () => {
  it('centres the card above the pin, the gap clear, the caret on the pin', () => {
    const placement = placeHudCard({ anchor: { x: 700, y: 500 }, card, bounds });
    expect(placement).toEqual({
      x: 700 - 140,
      y: 500 - HUD_GAP - 220,
      side: 'above',
      caretX: 140,
    });
    // Neither the pin nor the cursor's hotspot (on the pin) is under the card.
    expect(placement.y + card.height).toBeLessThan(500);
  });

  it('flips below when there is no room above', () => {
    const placement = placeHudCard({ anchor: { x: 700, y: 120 }, card, bounds });
    expect(placement.side).toBe('below');
    expect(placement.y).toBe(120 + HUD_GAP);
  });

  it('stays above and clamps when there is no room either way', () => {
    const placement = placeHudCard({
      anchor: { x: 700, y: 150 },
      card,
      bounds: { width: 1440, height: 300 },
    });
    expect(placement.side).toBe('above');
    expect(placement.y).toBe(HUD_EDGE);
  });

  it('clamps inside the box near an edge and moves the caret to keep pointing at the pin', () => {
    const left = placeHudCard({ anchor: { x: 40, y: 500 }, card, bounds });
    expect(left.x).toBe(HUD_EDGE);
    expect(left.x + left.caretX).toBe(40);

    // Too close to the edge for the caret to reach: it stops at the card's corner.
    const corner = placeHudCard({ anchor: { x: 12, y: 500 }, card, bounds });
    expect(corner.caretX).toBe(CARET_INSET);

    const right = placeHudCard({ anchor: { x: 1400, y: 500 }, card, bounds });
    expect(right.x).toBe(1440 - 280 - HUD_EDGE);
    expect(right.x + right.caretX).toBe(1400);
  });

  it('moves sideways off a glass panel while the caret still reaches the pin', () => {
    const list = { x: 1100, y: 16, width: 320, height: 760 };
    const placement = placeHudCard({ anchor: { x: 1060, y: 500 }, card, bounds, avoid: [list] });
    expect(placement.side).toBe('above');
    expect(placement.x + card.width).toBeLessThanOrEqual(list.x - HUD_EDGE);
    expect(placement.x + placement.caretX).toBe(1060);
  });

  it('tries the other side when sliding cannot clear a panel', () => {
    // A wide panel right above the pin: no sideways move clears it, below does.
    const banner = { x: 0, y: 0, width: 1440, height: 260 };
    const placement = placeHudCard({ anchor: { x: 700, y: 300 }, card, bounds, avoid: [banner] });
    expect(placement.side).toBe('below');
    expect(placement.y).toBe(300 + HUD_GAP);
  });

  it('keeps the first candidate when every option overlaps a panel', () => {
    const everywhere = { x: 0, y: 0, width: 1440, height: 836 };
    const placement = placeHudCard({
      anchor: { x: 700, y: 500 },
      card,
      bounds,
      avoid: [everywhere],
    });
    expect(placement).toMatchObject({ x: 560, side: 'above' });
  });
});

describe('followStep', () => {
  it('eases towards the target, independent of the frame rate', () => {
    const oneStep = followStep(0, 100, 1 / 30, 20);
    const twoSteps = followStep(followStep(0, 100, 1 / 60, 20), 100, 1 / 60, 20);
    expect(oneStep).toBeGreaterThan(0);
    expect(oneStep).toBeLessThan(100);
    expect(twoSteps).toBeCloseTo(oneStep, 6);
  });

  it('never overshoots', () => {
    expect(followStep(0, 100, 10, 20)).toBeLessThanOrEqual(100);
  });
});

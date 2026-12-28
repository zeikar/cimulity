import { describe, expect, it } from 'vitest';
import { FOAM } from '../visuals/style/groundColors';
import { BOAT_SWATCHES } from './boatShape';
import { QuadWriter } from './quadWriter';
import { SHIP_SWATCHES, drawShip } from './shipShape';
import type { ShipKind } from './shipTrips';

const SWATCHES = [...SHIP_SWATCHES, FOAM];
const HEADINGS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

/** Straight ahead at `angle`, at 0, 0 on the screen. */
function draw(angle: number, number = 0, wake = 0, kind: ShipKind = 'container') {
  const dir = { x: Math.cos(angle), y: Math.sin(angle) };
  const out = new QuadWriter(SWATCHES);
  drawShip(out, (behind) => ({ x: -dir.x * behind, y: -dir.y * behind, dir }), wake, kind, number, 1);
  return Array.from({ length: out.length }, (_, i) => {
    const at = (offset: number) => [0, 2, 4, 6].map((j) => out.positions[i * 8 + j + offset]);
    return { xs: at(0), ys: at(1), color: SWATCHES[Math.floor((out.uvs[i * 8] * SWATCHES.length * 2 - 0.5) / 2 + 1e-3)] };
  });
}

describe('drawShip', () => {
  it.each([['container', 45, 100], ['ferry', 30, 70], ['cruise', 55, 130]] as const)('%s: larger than a sailing boat, lower than a crane, and in the colours that the layers know, from every side', (kind, least, most) => {
    for (const angle of HEADINGS) for (let number = 0; number < 4; number++) {
      const ship = draw(angle, number, 0, kind);
      expect(ship.every(({ color }) => color !== undefined && color !== FOAM)).toBe(true);
      const [xs, ys] = [ship.flatMap((quad) => quad.xs), ship.flatMap((quad) => quad.ys)];
      const wide = Math.max(...xs) - Math.min(...xs), high = Math.max(...ys) - Math.min(...ys);
      expect(Math.max(wide, high)).toBeGreaterThan(least);
      expect(wide).toBeLessThan(most);
      expect(-Math.min(...ys)).toBeLessThan(64);
    }
    expect(BOAT_SWATCHES).toContain(FOAM);
  });

  it('has its shadow on the left, as everything else, whichever way it sails', () => {
    // The shadow is drawn first. Of two ships that sail opposite ways the shapes lie the same way round, so what is left is the way of the shadow.
    const middle = (angle: number) => draw(angle)[0].xs.reduce((sum, x) => sum + x, 0) / 4;
    for (const angle of HEADINGS) expect(middle(angle) + middle(angle + Math.PI)).toBeLessThan(-4);
  });

  it('has a wake only while it moves', () => {
    const foam = (wake: number) => draw(1, 0, wake, 'ferry').filter(({ color }) => color === FOAM).length;
    expect(foam(0)).toBe(0);
    expect(foam(0.5)).toBeGreaterThan(0);
  });

  it('has another load from one ship to the next', () => {
    expect(JSON.stringify(draw(1, 0))).not.toBe(JSON.stringify(draw(1, 1)));
    expect(JSON.stringify(draw(1, 0))).toBe(JSON.stringify(draw(1, 0)));
  });
});

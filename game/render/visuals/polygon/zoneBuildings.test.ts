import { describe, expect, it, vi } from 'vitest';
import type { BuildingType } from '@/game/core/Building';
import { DENSITY_CAPACITY_UNITS } from '@/game/core/buildingCapacity';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { BuildingKit, type Condition } from './buildingKit';
import type { Point } from './massingGeometry';
import { LOOK_VARIANTS, drawZoneBuilding, lookVariant, silhouetteTopPx, type ZoneLook } from './zoneBuildings';

const TYPES: BuildingType[] = ['residential', 'commercial', 'industrial'];
const DENSITIES = [0, 1, 2] as const;
const draw = (look: Partial<ZoneLook>) =>
  drawZoneBuilding({ type: 'residential', level: 5, density: 0, w: 1, h: 1, variant: 0, condition: 'normal', ...look });

/** Even-odd point-in-polygon. */
function contains(points: Point[], { x, y }: Point): boolean {
  let inside = false;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    if (a.y > y !== b.y > y && x <= ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

describe('height', () => {
  it.each(TYPES)('%s rises at least 7 px with every level', (type) => {
    for (let level = 2; level <= 5; level++) {
      expect(silhouetteTopPx(type, level, 0) - silhouetteTopPx(type, level - 1, 0)).toBeGreaterThanOrEqual(7);
    }
  });

  it.each(TYPES)('%s grows with density exactly as its capacity does', (type) => {
    for (const density of DENSITIES) {
      const wanted = (silhouetteTopPx(type, 5, 0) * DENSITY_CAPACITY_UNITS[density]) / DENSITY_CAPACITY_UNITS[0];
      expect(Math.abs(silhouetteTopPx(type, 5, density) - wanted)).toBeLessThanOrEqual(0.5);
    }
  });

  it.each(TYPES)('%s: Medium and High are taller than the state before on every lot, in every look', (type) => {
    for (const [w, h] of [[1, 1], [2, 1], [1, 2], [2, 2], [4, 1], [4, 4]]) {
      const range = DENSITIES.map((density) => {
        const tops = Array.from({ length: LOOK_VARIANTS }, (_, variant) => draw({ type, density, w, h, variant }).top);
        return { min: Math.min(...tops), max: Math.max(...tops) };
      });
      expect(range[1].min).toBeGreaterThan(range[0].max * 1.15);
      expect(range[2].min).toBeGreaterThan(range[1].max * 1.3);
    }
  });

  it('a badge stands on a roof, clear of every stack and silo', () => {
    const problems = new Set<string>();
    const round = vi.spyOn(BuildingKit.prototype, 'round');
    for (const type of TYPES) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 4; h++) {
      for (let level = 1; level <= 5; level++) for (const density of DENSITIES) { // looks move neither roofs nor stacks
        round.mockClear();
        const { badge, shapes } = draw({ type, w, h, level, density });
        const name = `${type} ${w}x${h} L${level} D${density}`;
        const stacks = new BuildingKit('normal', 0);
        // Tanks and masts stand on the roof itself and may be behind the glyph.
        for (const [cx, cy, sections, cap, n] of [...round.mock.calls]) {
          if (sections[0][0] === 0) stacks.round(cx, cy, sections, cap, n);
        }
        const stackShapes = new Set(stacks.shapes.map((s) => JSON.stringify(s.points)));
        const seenAt = (x: number, y: number) =>
          shapes.findLast((s) => s.line === undefined && contains(s.points, { x, y }));
        if (!seenAt(badge.x, badge.y + 1)) problems.add(`${name}: off the building`);
        // The glyph is 6 px wide and reaches 14 px above the badge point.
        for (const dx of [-3, 0, 3]) for (let dy = -14; dy <= 2; dy += 2) {
          const seen = seenAt(badge.x + dx, badge.y + dy);
          if (seen && stackShapes.has(JSON.stringify(seen.points))) problems.add(`${name}: on a stack`);
        }
      }
    }
    round.mockRestore();
    expect([...problems]).toEqual([]);
  });

  it('a badge stays on the roof when a sign or a roof unit is higher', () => {
    for (const level of [1, 2, 3, 4]) {
      const { badge, top } = draw({ type: 'commercial', level });
      const roof = silhouetteTopPx('commercial', level, 0);
      expect(top).toBeGreaterThan(roof);
      expect(badge.y).toBeCloseTo(16 - roof); // The middle of a one-tile lot is 16 px below its back corner.
    }
  });

  it('level 4 offices keep both roof units apart on one tile', () => {
    const prop = vi.spyOn(BuildingKit.prototype, 'prop');
    draw({ type: 'commercial', level: 4 });
    const [unit, hut] = prop.mock.calls.map(([rect]) => rect).slice(-2);
    prop.mockRestore();
    expect(hut.x0).toBeGreaterThanOrEqual(unit.x1);
  });
});

describe('every size, state, look and condition', () => {
  it('stays inside the lot and below the culling limit', () => {
    const problems = new Set<string>();
    const conditions: Condition[] = ['normal', 'unpowered', 'derelict'];
    for (const type of TYPES) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 4; h++) {
      for (let level = 1; level <= 5; level++) for (const density of DENSITIES) {
        for (let variant = 0; variant < LOOK_VARIANTS; variant++) for (const condition of conditions) {
          const kit = draw({ type, w, h, level, density, variant, condition });
          const name = `${type} ${w}x${h} L${level} D${density} ${condition}`;
          if (kit.shapes.length === 0) problems.add(`${name}: empty`);
          if (kit.top > MAX_BUILDING_LIFT_PX) problems.add(`${name}: too tall`);
          for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
            // Below the two front edges of the lot, or beside it. NaN fails too.
            const inside = x <= w * 32 && x >= -h * 32 && x / 2 + y <= w * 32 + 0.5 && y - x / 2 <= h * 32 + 0.5;
            if (!inside) problems.add(`${name}: outside`);
          }
        }
      }
    }
    expect([...problems]).toEqual([]);
  });
});

describe('looks and conditions', () => {
  it('a building id always gives the same look, and all looks occur', () => {
    const seen = new Set(Array.from({ length: 400 }, (_, id) => lookVariant(id)));
    expect(seen.size).toBe(LOOK_VARIANTS);
    expect(lookVariant(77)).toBe(lookVariant(77));
  });

  it.each(TYPES)('%s: losing power or people changes colours, never the height', (type) => {
    const conditions: Condition[] = ['normal', 'unpowered', 'derelict'];
    const [normal, unpowered, derelict] = conditions.map((condition) => draw({ type, w: 2, condition }));
    const colours = (kit: typeof normal) => kit.shapes.map((s) => s.color).join();
    expect(new Set([normal, unpowered, derelict].map(colours)).size).toBe(3);
    expect(unpowered.shapes.map((s) => s.points)).toEqual(normal.shapes.map((s) => s.points));
    expect([unpowered.top, derelict.top]).toEqual([normal.top, normal.top]);
  });

  it.each(TYPES)('%s: without power every window that changes goes near-black', (type) => {
    for (const level of [2, 3, 4, 5]) for (const density of DENSITIES) { // a level 1 factory shed has no glass
      const lit = draw({ type, level, density }).shapes;
      const dark = draw({ type, level, density, condition: 'unpowered' }).shapes;
      const glass = dark.filter((shape, i) => shape.color !== lit[i].color);
      expect(glass.length).toBeGreaterThan(0);
      const brightest = Math.max(...glass.flatMap(({ color }) => [color >> 16, (color >> 8) & 255, color & 255]));
      expect(brightest).toBeLessThan(0x30);
    }
  });
});

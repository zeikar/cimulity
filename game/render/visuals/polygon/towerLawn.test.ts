import { describe, expect, it } from 'vitest';
import { contains, type Frontage } from '@/game/core/buildingFootprint';
import { screenToTileRaw, tileToScreen } from '@/game/render/IsoTransform';
import type { Street } from '@/game/render/streetSides';
import { Turn, type Direction } from '@/game/render/turn';
import { POOL, TRUNK } from '../style/sharedColors';
import { PLAYGROUND } from '../style/yardColors';
import { towerFeet } from './homeTowers';
import type { FracRect } from './massingGeometry';
import { planTowerLawn, towerWays } from './towerLawn';
import { yardSeen, type YardFlat } from './yardPlan';
import { PROP_FRAMES, PROP_SCALE } from './yardPropFrames';
import { drawZoneBuilding } from './zoneBuildings';

const SIZE = 40;
const TURNS = ([0, 1, 2, 3] as Direction[]).map((direction) => new Turn(direction, SIZE, SIZE));
const SIDES: Record<Frontage, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const FRONTS = Object.keys(SIDES) as Frontage[];
const SIZES = [1, 2, 3, 4].flatMap((w) => [1, 2, 3, 4].map((h) => [w, h] as const)).filter(([w, h]) => w * h > 1);

interface Lot { w: number; h: number; streets: Frontage[]; flip: boolean; abandoned?: boolean }

const rectOf = ({ w, h }: Lot) => ({ x: 9 + w, y: 12 + h, w, h });
function planOf(lot: Lot) {
  const structureRect = rectOf(lot);
  const { x, y, w, h } = structureRect;
  // The first street is the frontage, which counts also without its road.
  const roads = lot.streets.slice(1);
  const isRoad = (tx: number, ty: number) => roads.some((side) => (
    { N: ty === y - 1, S: ty === y + h, E: tx === x + w, W: tx === x - 1 }[side] && (side === 'N' || side === 'S' ? tx >= x && tx < x + w : ty >= y && ty < y + h)));
  return planTowerLawn({ structureRect, frontage: lot.streets[0], abandoned: lot.abandoned ?? false }, lot.flip, (tx, ty) => (isRoad(tx, ty) ? 'road' : 'open'));
}

/** Every size, on either axis, with one street or more. */
const LOTS: Lot[] = SIZES.flatMap(([w, h]) => [false, true].flatMap((flip) => FRONTS.flatMap((front, i) => (
  [[], [1], [2], [1, 2], [1, 2, 3]].map((more): Lot => ({ w, h, flip, streets: [front, ...more.map((step) => FRONTS[(i + step) % 4])] }))))));
const nameOf = ({ w, h, flip, streets }: Lot) => `${w}x${h} ${streets.join('')} ${flip}`;

const boxOf = ({ points }: YardFlat): FracRect => {
  const [xs, ys] = [0, 1].map((i) => points.map((point) => point[i]));
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};
const meet = (a: FracRect, b: FracRect) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;

/** What is seen of a lot from one side: all in tiles of the picture from the back corner of the lot. */
function seenOf(lot: Lot, turn: Turn) {
  const rect = turn.rect(rectOf(lot));
  const { flats, things } = yardSeen(planOf(lot), turn);
  const sides = lot.streets.map((side) => turn.way({ x: SIDES[side][0], y: SIDES[side][1] }));
  const [sw, se] = [sides.some(({ y }) => y === 1), sides.some(({ x }) => x === 1)];
  const street: Street = sw && se ? 'SW+SE' : sw ? 'SW' : se ? 'SE' : 'away';
  return {
    w: rect.w, h: rect.h, street,
    boxes: flats.map(boxOf).map((box) => ({ x0: box.x0 - rect.x, x1: box.x1 - rect.x, y0: box.y0 - rect.y, y1: box.y1 - rect.y })),
    things: things.map(({ prop, x, y }) => ({ prop, x: x - rect.x, y: y - rect.y })),
    feet: towerFeet(rect.w, rect.h, lot.flip),
    ways: towerWays(rect.w, rect.h, lot.flip, street).map(boxOf),
  };
}

describe('the lawn round a tower of homes', () => {
  it('has nothing beyond the lot, below the tower or on the way to a door, from any side', () => {
    const wrong: string[] = [];
    for (const lot of LOTS) for (const turn of TURNS) {
      const { w, h, boxes, feet, ways } = seenOf(lot, turn);
      const name = `${nameOf(lot)} side ${turn.direction}`;
      for (const box of boxes) {
        if (box.x0 < 0 || box.y0 < 0 || box.x1 > w || box.y1 > h) wrong.push(`${name}: outside`);
        if ([...feet, ...ways].some((other) => meet(box, other))) wrong.push(`${name}: under something`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('has nothing that the wall behind it cuts off', () => {
    let count = 0;
    for (const lot of LOTS) for (const turn of TURNS) {
      const { things, feet } = seenOf(lot, turn);
      for (const { prop, x, y } of things) {
        const at = tileToScreen({ x, y });
        const top = screenToTileRaw(at.x, at.y + PROP_FRAMES[prop][5] / PROP_SCALE + 1);
        expect(feet.some((foot) => meet(foot, { x0: top.x, x1: top.x + 1e-3, y0: top.y, y1: top.y + 1e-3 })), `${prop} ${nameOf(lot)}`).toBe(false);
        count++;
      }
    }
    expect(count).toBeGreaterThan(100);
  });

  it('keeps its pool and playground clear of the trees, which stand at one place on the screen', () => {
    for (const lot of LOTS) for (const turn of TURNS) {
      const { w, h, boxes } = seenOf(lot, turn);
      // The form does not matter to the trees, the variant says how the towers lie.
      const { shapes } = drawZoneBuilding({ type: 'residential', level: 5, density: 2, w, h, form: 0, variant: lot.flip ? 2 : 0, quarter: 0, condition: 'normal' });
      const trunks = shapes.filter(({ color }) => color === TRUNK).map(({ points }) => screenToTileRaw((points[2].x + points[3].x) / 2, points[2].y));
      expect(trunks.length).toBeGreaterThan(1);
      for (const { x, y } of trunks) {
        expect(boxes.some((box) => meet(box, { x0: x, x1: x + 1e-3, y0: y, y1: y + 1e-3 })), `${nameOf(lot)} side ${turn.direction}`).toBe(false);
      }
    }
  });

  it('has a way from every door at a street that one sees, to the edge of the lot', () => {
    for (const [w, h] of SIZES) for (const flip of [false, true]) {
      const feet = towerFeet(w, h, flip);
      const isTwoAlongX = feet.length === 2 && feet[0].y0 === feet[1].y0;
      const ways = (street: Street) => towerWays(w, h, flip, street).map(boxOf);
      expect(ways('away')).toEqual([]);
      expect(ways('SW')).toHaveLength(isTwoAlongX ? 2 : 1);
      expect(ways('SE')).toHaveLength(feet.length === 2 && !isTwoAlongX ? 2 : 1);
      expect(ways('SW+SE')).toHaveLength(feet.length + 1);
      for (const { x0, x1, y0, y1 } of ways('SW')) {
        expect(y1).toBe(h);
        expect(feet.some((foot) => foot.y1 === y0 && Math.abs(foot.x0 + foot.x1 - x0 - x1) < 1e-9)).toBe(true);
      }
      for (const { x0, x1 } of ways('SE')) expect([x1, feet.some((foot) => foot.x1 === x0)]).toEqual([w, true]);
    }
  });

  it('has a pool and a playground on opposite sides where the lot is two tiles deep, so that one of them is always before the tower', () => {
    for (const [w, h] of [[2, 2], [3, 3]]) for (const front of FRONTS) {
      const { flats } = planOf({ w, h, flip: false, streets: [front] });
      const [pool, playground] = [POOL, PLAYGROUND].map((color) => flats.filter((flat) => flat.color === color).map(boxOf));
      expect([pool.length, playground.length]).toEqual([1, 1]);
      if (w > 2) continue;
      const { x, y } = rectOf({ w, h, flip: false, streets: [front] });
      const middle = ({ x0, x1, y0, y1 }: FracRect) => [(x0 + x1) / 2 - x - 1, (y0 + y1) / 2 - y - 1];
      const [a, b] = [middle(pool[0]), middle(playground[0])];
      expect(a.some((offset, i) => Math.abs(offset) > 0.6 && offset * b[i] < 0)).toBe(true);
    }
  });

  it('is plain where there is no room, where the streets go all round, and where nobody lives', () => {
    for (const [w, h] of [[2, 1], [1, 3]]) expect(planOf({ w, h, flip: false, streets: ['S'] }).flats).toEqual([]);
    expect(planOf({ w: 2, h: 2, flip: false, streets: ['S', 'E', 'N', 'W'] }).flats).toEqual([]);
    expect(planOf({ w: 2, h: 2, flip: false, streets: ['S'], abandoned: true })).toEqual({ flats: [], things: [], cells: [] });
  });

  it('says on which tile each thing stands', () => {
    for (const lot of LOTS) {
      const { things, cells } = planOf(lot);
      for (const { x, y, cell } of things) expect(contains({ ...cells[cell], w: 1, h: 1 }, { x: Math.floor(x), y: Math.floor(y) })).toBe(true);
      expect(new Set(things.map(({ cell }) => cell)).size).toBe(cells.length);
    }  });
});

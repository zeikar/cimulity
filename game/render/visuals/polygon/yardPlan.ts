/**
 * What stands in the yard of a lot: gardens behind homes, car parks behind shops, stacked goods behind plants. Pure.
 *
 * It is planned once in the tiles of the map, from the lot, its place and what lies round it, and `yardSeen` turns it for the
 * picture. Every tile has a plan of its own, so one that is cut off a lot leaves the others as they were; the tiles of
 * neighbours fit together, because the middle of a block belongs to several buildings and must look like one place.
 *
 * All of it is drawn with the ground, below every building. So nothing may rise more than `SLACK` px above the ground behind
 * it, and each of the four sides has other ground behind.
 */

import { isBuildingType, type Building, type BuildingType } from '@/game/core/Building';
import type { TileCoord } from '@/game/types/coordinates';
import type { Turn } from '@/game/render/turn';
import { LAWN } from '../style/sharedColors';
import { PARKING, PLAYGROUND, TERRACE, WILD_GROUND, YARD_MARK } from '../style/yardColors';
import { hash01 } from './buildingKit';
import { PROP_FRAMES, PROP_SCALE, type Prop } from './yardPropFrames';
import { formAt } from './zoneLooks';

export type YardLot = Pick<Building, 'type' | 'level' | 'abandoned'>;
/** On a tile beside the yard: another yard of that use, something that stands there, a road, or anything else. */
export type Beyond = BuildingType | 'built' | 'road' | 'open';

type Cut<P extends string, End extends string> = P extends `${infer Name}-${End}` ? Name : never;
/** The same along both axes, and what looks one way. The frames have one picture for each. */
type Lying = Cut<Prop, 'x'>;
type Driven = Cut<Prop, 'e'>;
type Upright = Exclude<Prop, `${Lying}-${'x' | 'y'}` | `${Driven}-${'e' | 's' | 'w' | 'n'}`>;

/** Quarter turns from +x. For what lies along an axis, 0 is x and 1 is y. */
type Way = 0 | 1 | 2 | 3;

/** All in tiles of the map. */
export interface YardFlat { points: [x: number, y: number][]; color: number; alpha: number }
/** `cell`: which tile of the yard it belongs to. `side`: of a hedge or fence, the side of that tile it closes; it can stand on the edge itself. */
export interface YardThing { prop: Upright | Lying | Driven; x: number; y: number; way: Way; cell: number; side?: { x: number; y: number } }
export interface YardPlan { flats: YardFlat[]; things: YardThing[] }

/** Screen px that a thing may rise above the ground behind it: about where the walls there begin. */
export const SLACK = 5;
/** Of a hedge or fence from the edge of the yard, where nothing beyond shares it. */
const INSET = 0.075;

/** The picture of a thing seen from a side `quarters` turns away. */
export function frameOf(prop: YardThing['prop'], way: Way, quarters = 0): Prop {
  const seen = (way + quarters) % 4;
  return ([prop, `${prop}-${'xy'[seen % 2]}`, `${prop}-${'eswn'[seen]}`] as Prop[]).find((name) => name in PROP_FRAMES)!;
}

export function planYard(own: YardLot, cells: readonly TileCoord[], beyondAt: (x: number, y: number) => Beyond): YardPlan {
  const flats: YardFlat[] = [];
  const things: YardThing[] = [];
  /** The tile that is planned now. */
  let index = 0;
  const isOwn = (x: number, y: number) => cells.some((cell) => cell.x === x && cell.y === y);
  const yardAt = (x: number, y: number): BuildingType | null => {
    const beyond = isOwn(x, y) ? own.type : beyondAt(x, y);
    return isBuildingType(beyond) ? beyond : null;
  };

  const flat = (x0: number, y0: number, x1: number, y1: number, color: number, alpha = 1) => {
    flats.push({ points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], color, alpha });
  };

  /** Is there ground enough behind a thing with this much of the ground under it to each side, whatever side one looks from? */
  const fits = (prop: YardThing['prop'], x: number, y: number, dx: number, dy: number): boolean => {
    const rise = -PROP_FRAMES[frameOf(prop, 0)][5] / PROP_SCALE - (dx + dy) * 16 - SLACK;
    return [[-dx, -dy], [dx, -dy], [dx, dy], [-dx, dy]].every(([cx, cy]) =>
      isOwn(Math.floor(x + cx), Math.floor(y + cy)) && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([sx, sy]) =>
        // Straight up on the screen is along a diagonal of the tiles.
        [0.25, 0.5, 0.75, 1].every((part) => {
          const away = (Math.max(0, rise) / 32) * part;
          return yardAt(Math.floor(x + cx + sx * away), Math.floor(y + cy + sy * away)) !== null;
        })));
  };
  /** `along` and `across`: half the ground under it. */
  const put = (prop: YardThing['prop'], x: number, y: number, way: Way = 0, along = 0, across = 0): boolean => {
    const ok = way % 2 === 0 ? fits(prop, x, y, along, across) : fits(prop, x, y, across, along);
    if (ok) things.push({ prop, x, y, way, cell: index });
    return ok;
  };

  for (const [i, cell] of cells.entries()) {
    index = i;
    const chance = (salt: number) => hash01(cell.x, cell.y, salt, 300);
    const pick = (salt: number, count: number) => Math.floor(chance(salt) * count);
    const form = formAt(cell.x, cell.y);
    /** The layout of a tile or one of its mirror images. */
    const [flipX, flipY, swap] = [1, 2, 3].map((salt) => chance(salt) < 0.5);
    const at = (u: number, v: number): [number, number] => {
      const [a, b] = swap ? [v, u] : [u, v];
      return [cell.x + (flipX ? 1 - a : a), cell.y + (flipY ? 1 - b : b)];
    };
    const along: Way = swap ? 1 : 0;

    if (own.abandoned) wild();
    else if (own.type === 'residential') garden();
    else if (own.type === 'commercial') carPark();
    else worksYard();
    borders();

    /** The highest that fits at one of the places. */
    function plant(tree: Upright, places: [number, number][]): void {
      for (const prop of [tree, 'tree-small', 'bush'] as const) for (const [u, v] of places) if (put(prop, ...at(u, v))) return;
    }

    /** One thing to look at and one tree; the rest is lawn. */
    function garden(): void {
      const flower: Upright = chance(4) < 0.5 ? 'bush-flowers' : 'bush-roses';
      if (form === 0 && own.level >= 3) {
        put('pool', ...at(0.46, 0.5), along, 0.36, 0.25);
        put(flower, ...at(0.13, 0.13));
        plant('tree-small', [[0.88, 0.14], [0.88, 0.86], [0.12, 0.88]]);
      } else if (form === 1) {
        put('beds', ...at(0.44, 0.44), along, 0.35, 0.27);
        plant('tree-small', [[0.88, 0.5], [0.5, 0.86], [0.86, 0.84]]);
      } else if (form === 2) {
        const [[x0, y0], [x1, y1]] = [at(0.18, 0.18), at(0.7, 0.7)];
        flat(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), TERRACE.base);
        put(`parasol-${pick(5, 3) as 0 | 1 | 2}`, ...at(0.46, 0.46));
        plant('tree', [[0.86, 0.5], [0.5, 0.86], [0.84, 0.84]]);
      } else if (form === 3) {
        put('shed', ...at(0.3, 0.3), along, 0.15, 0.12);
        plant('tree-fruit', [[0.72, 0.7], [0.58, 0.58]]);
        put(flower, ...at(0.16, 0.82));
      } else if (own.level >= 2) {
        const [x, y] = at(0.47, 0.47);
        flats.push({ points: Array.from({ length: 12 }, (_, i) => [x + 0.35 * Math.cos((i * Math.PI) / 6), y + 0.35 * Math.sin((i * Math.PI) / 6)]), color: PLAYGROUND, alpha: 1 });
        put('swing', ...at(0.42, 0.4), along, 0.18, 0);
        put('sandpit', ...at(0.62, 0.66), 0, 0.12, 0.12);
        plant('tree', [[0.86, 0.14], [0.14, 0.86], [0.86, 0.86]]);
      } else {
        plant('tree', [[0.5, 0.5]]);
        put(flower, ...at(0.2, 0.76));
        put('bush', ...at(0.78, 0.2));
      }
    }

    /** Bays along one side and a lane beside them. Where two rows meet, their lanes do, so that a whole block has one car park. */
    function carPark(): void {
      const shop = (dx: number, dy: number) => yardAt(cell.x + dx, cell.y + dy) === 'commercial';
      const [across, down] = [shop(-1, 0) || shop(1, 0), shop(0, -1) || shop(0, 1)];
      const row = across || !down;
      const [before, after] = row ? [shop(0, -1), shop(0, 1)] : [shop(-1, 0), shop(1, 0)];
      const first = before === after ? (row ? cell.y : cell.x) % 2 === 0 : after;
      /** `far`: from the edge with the bays. */
      const place = (a: number, far: number): [number, number] => {
        const b = first ? far : 1 - far;
        return row ? [cell.x + a, cell.y + b] : [cell.x + b, cell.y + a];
      };
      const strip = (a0: number, b0: number, a1: number, b1: number, color: number) => {
        const [[x0, y0], [x1, y1]] = [place(a0, b0), place(a1, b1)];
        flat(x0, Math.min(y0, y1), x1, Math.max(y0, y1), color);
      };
      strip(0, 0, 1, 1, PARKING.base);
      strip(0, 0, 1, 0.48, PARKING.bay);
      for (const bay of [0, 1, 2, 3]) strip(bay / 4, 0.06, bay / 4 + 0.022, 0.48, PARKING.line);
      const planted = chance(6) < 0.45 ? pick(7, 4) : -1;
      const inwards = chance(8) < 0.7;
      for (const bay of [0, 1, 2, 3]) {
        const middle = place((bay + 0.5) / 4, 0.27);
        if (bay === planted) {
          strip(bay / 4 + 0.03, 0.07, (bay + 1) / 4, 0.46, LAWN);
          if (!put('tree-small', ...middle)) put('bush', ...middle);
        } else if (bay === (planted + 2) % 4 || chance(20 + bay) < 0.6) {
          // At least one car, or it is only a grey tile, and never two of one colour side by side.
          const color = ((pick(9, 5) + bay * 2) % 5) as 0 | 1 | 2 | 3 | 4;
          const out = (chance(30 + bay) < 0.8) === inwards;
          put(`car-${color}`, ...middle, ((row ? 1 : 0) + (out === first ? 0 : 2)) as Way, 0.17, 0.08);
        }
      }
      if (before || after) {
        // An island between the two lanes, one half from each tile, with a tree of the one that comes first.
        strip(0.24, 0.92, 0.76, 1, LAWN);
        if (first) put('tree-small', ...place(0.5, 0.96));
      } else if (chance(10) < 0.6) {
        const [x, y] = place(0.5, 1.5);
        const beyond = beyondAt(Math.floor(x), Math.floor(y));
        // Anything else has a hedge or a fence on the edge.
        const isBare = beyond === 'built' || beyond === 'road';
        put('trough', ...place(0.5, isBare ? 0.9 : 0.78), row ? 0 : 1, 0.2, 0.06);
      }
    }

    /** All along one axis, so that the yards of a block look like one. */
    function worksYard(): void {
      const { x, y } = cell;
      const marks = (v0: number, v1: number) => {
        const w = 0.022;
        for (const v of [v0, v1 - w]) flat(x + 0.1, y + v, x + 0.9, y + v + w, YARD_MARK);
        for (const u of [0.1, 0.9 - w]) flat(x + u, y + v0, x + u + w, y + v1, YARD_MARK);
      };
      const color = pick(11, 3) as 0 | 1 | 2;
      if (form === 0) {
        marks(0.12, 0.88);
        for (const [i, v] of [0.32, 0.68].entries()) put(`container-${((color + i) % 3) as 0 | 1 | 2}`, x + 0.5, y + v, 0, 0.3, 0.12);
      } else if (form === 1) {
        marks(0.24, 0.76);
        const isLorry = put('lorry', x + 0.5, y + 0.5, chance(12) < 0.5 ? 0 : 2, 0.32, 0.1);
        if (!isLorry) put(`container-${color}`, x + 0.5, y + 0.5, 0, 0.3, 0.12);
      } else if (form === 2 && own.level >= 2) {
        put('silo', x + 0.5, y + 0.5);
        put('barrels', x + 0.24, y + 0.76, 0, 0.12, 0.12);
      } else if (form === 3) {
        put('crates', x + 0.41, y + 0.41, 0, 0.2, 0.2);
        put('barrels', x + 0.76, y + 0.7, 0, 0.12, 0.12);
      } else {
        put('pipes', x + 0.48, y + 0.28, 0, 0.28, 0.13);
        if (own.level >= 2) put('tank', x + 0.52, y + 0.66, 0, 0.24, 0.09);
        else put('crates', x + 0.59, y + 0.6, 0, 0.2, 0.2);
      }
    }

    function wild(): void {
      const ground = { residential: WILD_GROUND.lawn, commercial: WILD_GROUND.paving, industrial: WILD_GROUND.apron }[own.type];
      flat(cell.x, cell.y, cell.x + 1, cell.y + 1, ground, 0.85);
      const bare = own.type === 'residential' ? WILD_GROUND.bare : WILD_GROUND.lawn;
      for (const [i, [u, v]] of [[0.34, 0.36], [0.68, 0.66]].entries()) {
        const [x, y] = at(u, v);
        const points = Array.from({ length: 9 }, (_, j): [number, number] => {
          const reach = 0.23 * (0.7 + 0.5 * chance(40 + i * 10 + j));
          return [x + reach * Math.cos((j * 2 * Math.PI) / 9), y + reach * Math.sin((j * 2 * Math.PI) / 9)];
        });
        flats.push({ points, color: bare, alpha: 0.8 });
      }
      put(form % 2 === 0 ? 'boards' : 'dead-tree', ...at(0.48, 0.48));
      put('wild-bush', ...at(0.72, 0.28));
      put('weeds', ...at(0.24, 0.7));
      put('weeds', ...at(0.8, 0.78));
    }

    /**
     * Hedge or fence towards open land and other uses. What two yards share belongs to one of them. A building closes the yard
     * itself, and a road beside homes has a hedge of its own.
     */
    function borders(): void {
      for (const [dx, dy, way] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]] as const) {
        const [x, y] = [cell.x + dx, cell.y + dy];
        if (isOwn(x, y)) continue;
        const beyond = beyondAt(x, y);
        if (!closes(beyond, dx + dy > 0)) continue;
        const inset = isBuildingType(beyond) ? 0 : INSET;
        const prop = own.type === 'industrial' ? 'wire' : own.abandoned ? 'hedge-wild' : 'hedge';
        for (const half of [0.25, 0.75]) {
          if (own.abandoned && hash01(x, y, half * 4, 301) < 0.35) continue;
          const from = (d: number) => (d < 0 ? inset : 1 - inset);
          things.push({ prop, ...(way === 0 ? { x: cell.x + half, y: cell.y + from(dy) } : { x: cell.x + from(dx), y: cell.y + half }), way, cell: index, side: { x: dx, y: dy } });
        }
      }
    }
  }
  return { flats, things };

  function closes(beyond: Beyond, isLater: boolean): boolean {
    if (beyond === 'built') return false;
    if (beyond === 'road') return own.type === 'industrial';
    if (beyond === 'open') return true;
    if (beyond === own.type) return own.type === 'residential' && isLater;
    return CLOSED[own.type] > CLOSED[beyond];
  }
}

/** Of two yards of different uses the one with the higher number closes the edge between them. */
const CLOSED: Record<BuildingType, number> = { commercial: 0, industrial: 1, residential: 2 };

/** A yard as it lies in the picture: in tiles of the picture, back to front. */
export interface SeenYard { flats: YardFlat[]; things: { prop: Prop; x: number; y: number; cell: number }[] }

export function yardSeen({ flats, things }: YardPlan, turn: Turn): SeenYard {
  const placed = things.map(({ prop, x, y, way, cell, side }) => {
    const [at, out] = [turn.point({ x, y }), side && turn.way(side)];
    return { thing: { prop: frameOf(prop, way, turn.direction), ...at, cell }, depth: at.x + at.y, edge: out ? out.x + out.y : 0 };
  });
  // The middles of long things do not tell which is nearer: a hedge or fence goes behind or before all that stands on its tile.
  const order = placed.map((one) => {
    if (one.edge === 0) return { ...one, from: one.depth };
    const depths = placed.filter(({ thing, edge }) => edge === 0 && thing.cell === one.thing.cell).map(({ depth }) => depth);
    return { ...one, from: one.edge < 0 ? Math.min(one.depth, ...depths) : Math.max(one.depth, ...depths) };
  }).sort((a, b) => a.from - b.from || a.edge - b.edge || a.depth - b.depth);
  const seen = order.map(({ thing }) => thing);
  return {
    flats: flats.map(({ points, ...paint }) => ({ ...paint, points: points.map(([x, y]) => { const p = turn.point({ x, y }); return [p.x, p.y]; }) })),
    // The pictures of a hedge and a fence begin at their first end, whatever side that is.
    things: seen.map((thing) => (/^(hedge|wire)/.test(thing.prop) ? { ...thing, [thing.prop.endsWith('x') ? 'x' : 'y']: thing[thing.prop.endsWith('x') ? 'x' : 'y'] - 0.25 } : thing)),
  };
}

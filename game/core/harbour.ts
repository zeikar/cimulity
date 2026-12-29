/**
 * Harbours, for goods or for people: where one can stand, which way it looks, and whether ships reach it. Pure.
 *
 * A harbour is built on level land one step above the sea, with a straight shore along one of its sides. Its quay lies over
 * that shore, so nothing else can be built there. In front of the quay a ship needs open water to turn in, and from there a
 * way as wide to the edge of the map, because ships come from elsewhere: a lake in the middle of the land gets none.
 */

import { remembered } from './remembered';
import { ORTHOGONAL, touchesRoad } from './roadGraph';
import { isHarbour, structureFootprintSize } from './StructureMap';
import type { HarbourType, Structure, Way } from './StructureMap';
import { SEA_LEVEL, tileVertices } from './Terrain';
import type { World } from './World';

type Cell = { readonly x: number; readonly y: number };

/** Industry this near to a harbour can grow denser on ordinary demand, and visitors go to shops this near to a ferry terminal. Chebyshev distance in tiles, from the nearest tile of it. */
export const HARBOUR_RADIUS = 10;
const { w: SIZE } = structureFootprintSize('harbour');
/** From the south round, so that one with water on two sides has its quay where the viewer of the unturned map sees it. */
export const WAYS: readonly Way[] = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }];
/** The middle of the water in which a ship turns, in rows from the harbour. */
const BASIN = 3;

/** The three tiles `out` rows from the side of a harbour at `anchor`; 1 is the shore. */
export function rowOf({ x, y }: Cell, way: Way, out: number): Cell[] {
  const from = (step: number) => (step > 0 ? SIZE - 1 + out : -out);
  return Array.from({ length: SIZE }, (_, i) => ({ x: x + (way.x === 0 ? i : from(way.x)), y: y + (way.y === 0 ? i : from(way.y)) }));
}

const isFree = (world: World, x: number, y: number): boolean => world.getMap().getTile(x, y) !== null && !world.isBridge(x, y) && !world.getRails().has(x, y);

/** Water in all four corners, and neither a bridge nor a track over it. */
export function isOpenWater(world: World, x: number, y: number): boolean {
  const terrain = world.getTerrain();
  return isFree(world, x, y) && tileVertices(x, y).every(([vx, vy]) => terrain.getVertexHeight(vx, vy) <= SEA_LEVEL);
}

/** Whether a ship fits there: a tile of the map with open water all round it, or the edge of the map. */
function isWide(world: World, x: number, y: number): boolean {
  if (!isOpenWater(world, x, y)) return false;
  const map = world.getMap();
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.getTile(x + dx, y + dy) !== null && !isOpenWater(world, x + dx, y + dy)) return false;
  return true;
}

/** The land falls into the sea along the whole side: the far corners of the tiles beside it are under water. */
function hasShore(world: World, anchor: Cell, way: Way): boolean {
  const terrain = world.getTerrain();
  return rowOf(anchor, way, 1).every(({ x, y }) => isFree(world, x, y)
    && tileVertices(x, y).every(([vx, vy]) => (vx - x - 0.5) * way.x + (vy - y - 0.5) * way.y < 0 || terrain.getVertexHeight(vx, vy) <= SEA_LEVEL));
}

/** Where a ship turns before the quay. */
export const basinOf = (anchor: Cell, way: Way): Cell => rowOf(anchor, way, BASIN)[1];

export const wayOf = ({ way }: Pick<Structure, 'way'>): Way => way ?? WAYS[0];

/** For every tile how many steps a ship is from the edge of the map; -1 where none can come from there. Everybody gets the same array, so nobody may write to it. */
export const seaLanes = remembered((world) => world.getLandRevision(), (world): Int32Array => {
  const width = world.getMap().getWidth(), height = world.getMap().getHeight();
  const steps = new Int32Array(width * height).fill(-1);
  let layer: Cell[] = [];
  const reach = (x: number, y: number, step: number, into: Cell[]) => {
    if (x < 0 || y < 0 || x >= width || y >= height || steps[y * width + x] !== -1 || !isWide(world, x, y)) return;
    steps[y * width + x] = step;
    into.push({ x, y });
  };
  for (let x = 0; x < width; x++) for (const y of [0, height - 1]) reach(x, y, 0, layer);
  for (let y = 0; y < height; y++) for (const x of [0, width - 1]) reach(x, y, 0, layer);
  for (let step = 1; layer.length > 0; step++) {
    const next: Cell[] = [];
    for (const { x, y } of layer) for (const { dx, dy } of ORTHOGONAL) reach(x + dx, y + dy, step, next);
    layer = next;
  }
  return steps;
});

const isLane = (world: World, { x, y }: Cell, lanes: Int32Array): boolean => world.getMap().getTile(x, y) !== null && lanes[y * world.getMap().getWidth() + x] >= 0;

/** The side on which a harbour at `anchor` would have its quay, on level ground or on ground to be levelled for it; null where no ship would come. */
export const harbourWay = (world: World, anchor: Cell, lanes: Int32Array): Way | null =>
  WAYS.find((way) => isLane(world, basinOf(anchor, way), lanes) && hasShore(world, anchor, way)) ?? null;

/** Every anchor on dry land with such a side, whatever stands there. */
export function harbourPlaces(world: World, lanes: Int32Array): Cell[] {
  const map = world.getMap(), width = map.getWidth();
  const places = new Map<number, Cell>();
  const off = BASIN + (SIZE - 1) / 2;
  lanes.forEach((steps, i) => {
    if (steps < 0) return;
    const x = i % width, y = Math.floor(i / width);
    for (const way of WAYS) {
      // Most lanes lie amid the water, so first a look at where its middle would be.
      const middle = { x: x - way.x * off, y: y - way.y * off };
      if (map.getTile(middle.x, middle.y) === null || world.isWater(middle.x, middle.y)) continue;
      const anchor = { x: middle.x - 1, y: middle.y - 1 };
      const isDry = [0, -1, -2].every((out) => rowOf(anchor, way, out).every((cell) => map.getTile(cell.x, cell.y) !== null && !world.isWater(cell.x, cell.y)));
      if (isDry && hasShore(world, anchor, way)) places.set(anchor.y * width + anchor.x, anchor);
    }
  });
  return [...places.values()];
}

const harboursIn = (world: World): Structure[] => [...world.getStructureMap().iterStructures()].filter(({ type }) => isHarbour(type));

/** Whether ships reach one that stands. */
export const hasShips = (world: World, { anchor, way }: Pick<Structure, 'anchor' | 'way'>, lanes: Int32Array): boolean => isLane(world, basinOf(anchor, wayOf({ way })), lanes);

/** Whether the quay ends on land. A tile counts as water only with all its corners under it: the quay holds the corners it shares with the next row, which can never rise. */
export function isLandlocked(world: World, { anchor, way }: Pick<Structure, 'anchor' | 'way'>): boolean {
  const terrain = world.getTerrain();
  return rowOf(anchor, wayOf({ way }), 2).every(({ x, y }) => tileVertices(x, y).some(([vx, vy]) => terrain.getVertexHeight(vx, vy) > SEA_LEVEL));
}

/** The harbours that do something: a road touches them and ships come. Of both types, or of one. */
export function workingHarbours(world: World, only?: HarbourType): Structure[] {
  const harbours = harboursIn(world).filter(({ type }) => only === undefined || type === only);
  if (harbours.length === 0) return harbours;
  const lanes = seaLanes(world);
  return harbours.filter((harbour) => touchesRoad(world.getMap(), harbour.footprint) && hasShips(world, harbour, lanes));
}

export function isNear(structures: readonly Structure[], x: number, y: number): boolean {
  return structures.some(({ footprint }) => footprint.some((cell) => Math.max(Math.abs(cell.x - x), Math.abs(cell.y - y)) <= HARBOUR_RADIUS));
}

/** The shore under a quay, where no road, track or terrain tool may go. */
export const quayOf = ({ anchor, way }: Pick<Structure, 'anchor' | 'way'>): Cell[] => rowOf(anchor, wayOf({ way }), 1);

export const quays = (world: World): Cell[] => harboursIn(world).flatMap(quayOf);

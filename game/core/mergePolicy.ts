import type { TileCoord } from '../types/coordinates';
import { isSkyscraper, type Building } from './Building';
import type { Frontage, Rect } from './buildingFootprint';
import { containsRect, lotBboxOf } from './buildingFootprint';
import type { DemandVector } from './Demand';
import { GROWTH_DEMAND_THRESHOLD } from './Demand';
import { GIANT, GIANT_RADIUS, GROWTH_COOLDOWN_INTERVALS, isGiantSize, JOINED_MAX_TILES, placeNumber, stagger, ZONE_MAX_LEVEL } from './growthConstants';
import { isImpossible, maxDensityForLot } from './landAllowance';
import type { World } from './World';
import { padHeight, standsOnPad } from './lotGround';
import { LOT_MAX_DEPTH, canExtendStructure, footprintCells, heightsOf, pickFrontage } from './zoneGrowth';

/** Whether a building has the level and the size to join its neighbours; the tile panel asks for this alone. */
export function isGrownToJoin({ level, density, structureRect, footprint, frontage }: Building): boolean {
  if (level < ZONE_MAX_LEVEL) return false;
  const lot = lotBboxOf(footprint);
  // Land comes first and density after it. But what already has land for High is a tower before it joins again, or a
  // district would be 3 by 3 tiles everywhere before one of them stood.
  if (density < 2 && maxDensityForLot(lot, frontage) === 2) return false;
  return !canExtendStructure(structureRect, lot, frontage);
}

/**
 * Whether a building may join its neighbours once it has waited, as far as it alone decides. A derelict one is kept out by
 * World.tick, which knows who was derelict when the pass began.
 *
 * Demand only has to be positive: who has no cheaper way left to grow has nothing else to answer it with, and a balanced
 * city never has more.
 */
export function mayJoinLater(building: Building, demand: DemandVector): boolean {
  return demand[building.type] > GROWTH_DEMAND_THRESHOLD && isGrownToJoin(building);
}

export function mayJoin(building: Building, demand: DemandVector): boolean {
  return building.age >= GROWTH_COOLDOWN_INTERVALS + stagger(building.id) && mayJoinLater(building, demand);
}

const SIDES = Array.from({ length: LOT_MAX_DEPTH }, (_, i) => i + 1);
/** Width and height of all land for two or more: the largest first, and of equal ones the narrower. */
const PLOT_SIZES = SIDES.flatMap((w) => SIDES.map((h) => ({ w, h }))).filter(({ w, h }) => w * h > 1).sort((a, b) => b.w * b.h - a.w * a.h);

/**
 * All land on which some of `grown` could stand, size by size, and each size from north to south, then west to east.
 * So a pass depends on the map alone, not on which building came first.
 */
export function* plotsOf(grown: Iterable<Building>): Generator<Rect> {
  const corners = [...grown].map(({ anchor }) => anchor).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const size of PLOT_SIZES) for (const { x, y } of corners) yield { x, y, ...size };
}

/** The buildings of `grown` whose lots fill `plot` exactly, if there are two or more and all of one use. */
function groupOn(plot: Rect, grown: ReadonlySet<Building>, world: World): Building[] | null {
  const buildings = world.getMap().getBuildings();
  const group = new Set<Building>();
  let type: Building['type'] | null = null;
  for (let y = plot.y; y < plot.y + plot.h; y++) {
    for (let x = plot.x; x < plot.x + plot.w; x++) {
      const building = buildings.getBuildingAt(x, y);
      if (building === null || !grown.has(building)) return null;
      if (group.has(building)) continue;
      if (building.type !== (type ??= building.type) || !containsRect(plot, lotBboxOf(building.footprint))) return null;
      group.add(building);
    }
  }
  return group.size > 1 ? [...group] : null;
}

/** The smallest rectangle round `stood` that touches the street over the whole width of `plot`. */
function builtOn({ x, y, w, h }: Rect, frontage: Frontage, stood: readonly Rect[]): Rect {
  switch (frontage) {
    case 'N': return { x, y, w, h: Math.max(...stood.map((one) => one.y + one.h)) - y };
    case 'W': return { x, y, w: Math.max(...stood.map((one) => one.x + one.w)) - x, h };
    case 'S': {
      const top = Math.min(...stood.map((one) => one.y));
      return { x, y: top, w, h: y + h - top };
    }
    case 'E': {
      const left = Math.min(...stood.map((one) => one.x));
      return { x: left, y, w: x + w - left, h };
    }
  }
}

function isTooLarge(built: Rect, plot: Rect, group: readonly Building[]): boolean {
  if (Math.max(built.w, built.h) <= JOINED_MAX_TILES) return false;
  // With a yard behind it a giant would grow deeper.
  return !isGiantSize(built) || plot.w * plot.h > GIANT.short * GIANT.long || !group.every(isSkyscraper);
}

export function isGiant(building: Pick<Building, 'type' | 'density' | 'structureRect'>): boolean {
  return isGiantSize(building.structureRect) && isSkyscraper(building);
}

/** Whether one of `giants` stands within GIANT_RADIUS of `built`, from the nearest tile of the one to the nearest of the other. */
export function isGiantNear(built: Rect, giants: readonly Rect[]): boolean {
  return giants.some(({ x, y, w, h }) =>
    Math.max(x - (built.x + built.w - 1), built.x - (x + w - 1), y - (built.y + built.h - 1), built.y - (y + h - 1)) <= GIANT_RADIUS);
}

export interface Joined {
  readonly group: readonly Building[];
  readonly shape: Omit<Building, 'id'>;
  /** It builds over a yard, so it has more floor than the group had. */
  readonly addsFloor: boolean;
}

/**
 * What `plot` would carry if the buildings of `grown` on it became one, or null if they cannot. Whether demand is enough
 * where it adds floor, whether the land at the new street corner carries the level, and whether a giant is too near to
 * another, is asked by World.tick.
 */
export function joinOn(plot: Rect, grown: ReadonlySet<Building>, world: World): Joined | null {
  const group = groupOn(plot, grown, world);
  if (group === null) return null;
  const [first] = group;
  // Each has a road in front, so that the plot has one too.
  const frontage = group.every((one) => one.frontage === first.frontage) ? first.frontage : pickFrontage(plot, world)!;
  // On a slope the pad of the whole lies between those of its parts, and may be too far from some of the land.
  const heightAt = heightsOf(world), pad = padHeight(plot, frontage, heightAt);
  if (!footprintCells(plot).every(({ x, y }) => standsOnPad(x, y, pad, heightAt))) return null;
  const structureRect = builtOn(plot, frontage, group.map((one) => one.structureRect));
  // The highest of the group, so that nobody is lost.
  const density = Math.max(...group.map((one) => one.density)) as Building['density'];
  if (isTooLarge(structureRect, plot, group) || isImpossible(density, plot, frontage)) return null;
  return {
    group,
    shape: {
      type: first.type, footprint: footprintCells(plot), anchor: { x: plot.x, y: plot.y }, level: ZONE_MAX_LEVEL, density,
      age: 0, abandoned: false, frontage, structureRect,
    },
    addsFloor: structureRect.w * structureRect.h > group.reduce((sum, one) => sum + one.structureRect.w * one.structureRect.h, 0),
  };
}

/**
 * Those of `planned` whose turn is in this pass: three, or one for every hundred buildings of the city if that is more. A
 * city where many could join at once would be all scaffolding otherwise. The largest land comes first, because who
 * waits can lose it, if demand falls or one of them gets denser. Among equals a number of the place decides, so that they
 * lie all over the map. `origin`: that of the World.
 */
export function whoseTurn(planned: readonly Joined[], buildings: number, origin: TileCoord = { x: 0, y: 0 }): Joined[] {
  const turn = ({ shape: { anchor } }: Joined) => placeNumber(anchor.x - origin.x, anchor.y - origin.y);
  const size = ({ shape: { footprint } }: Joined) => footprint.length;
  const first = new Set([...planned].sort((a, b) => size(b) - size(a) || turn(a) - turn(b)).slice(0, Math.max(3, Math.ceil(buildings / 100))));
  return planned.filter((joined) => first.has(joined));
}

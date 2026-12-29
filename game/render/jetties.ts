/**
 * Small wooden jetties where people live near the water, each with a rowing boat: where they stand, and what they look like. Only
 * the look: they cost and do nothing, and follow from the city, so nothing of them is saved. Pure.
 */

import { SEA_LEVEL } from '../core/Terrain';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { turnOf } from './cityView';
import { watersOf } from './life/boatTrips';
import { endlessHeights } from './terrain/tileCornerHeights';
import type { Shape } from './visuals/polygon/buildingKit';
import { beachObject, decoHash } from './visuals/polygon/decorationPlacement';
import { fracToLocal, type Point } from './visuals/polygon/massingGeometry';
import { snowIn } from './visuals/style/seasons';
import { CAR_COLORS, WOOD, WOOD_DARK } from './visuals/style/sharedColors';
import { LIGHT, SHADOW_COLOR, inShade } from './visuals/style/tone';

/** `x`, `y`: the tile of the beach that it starts on; `way`: the step from there to open water; `boat`: any whole number. */
export interface Jetty extends TileCoord {
  way: TileCoord;
  boat: number;
}

const WAYS: readonly TileCoord[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
/** So many tiles behind the beach a home has its jetty, also across a street. */
const REACH = 3;
const SALT = 57;

/** A tile of the beach with the water straight before it and nothing on its sand; `place`: see `Turn.place`. */
interface Shore extends TileCoord { way: TileCoord; place: TileCoord }

export function straightShores(world: World): Shore[] {
  const terrain = world.getTerrain();
  const heightAt = endlessHeights(terrain);
  const shores: Shore[] = [];
  for (let y = 0; y < terrain.getHeight(); y++) for (let x = 0; x < terrain.getWidth(); x++) {
    if (!world.isWater(x, y)) continue;
    // Straight across a straight shore: the two corners ahead are wet and the two behind are dry.
    const way = WAYS.find((step) => CORNERS.every(([u, v]) => {
      const isAhead = (u - 0.5) * step.x + (v - 0.5) * step.y > 0;
      return isAhead === heightAt(x + u, y + v) <= SEA_LEVEL;
    }));
    if (way === undefined) continue;
    const place = turnOf(world).place({ x, y });
    if (beachObject(place.x, place.y, (dx, dy) => heightAt(x + dx, y + dy), SEA_LEVEL) === null) shores.push({ x, y, way, place });
  }
  return shores;
}

/** The dice of a place on the shore if they are higher than those to its left and right, and else null: never two side by side, and about every third place. */
export function shorePick({ way, place: { x, y } }: Shore, salt: number): number | null {
  const pick = decoHash(x, y, salt);
  return [-1, 1].some((side) => decoHash(x - side * way.y, y + side * way.x, salt) >= pick) ? null : pick;
}

/** Where the ground has room for one, in tiles of core. Ask again only when the ground changes: that takes much longer than `jettiesOf`. */
export function landingsOf(world: World): Jetty[] {
  return straightShores(world).flatMap((shore) => {
    const pick = shorePick(shore, SALT);
    return pick === null ? [] : [{ x: shore.x, y: shore.y, way: shore.way, boat: pick % BOATS.length }];
  });
}

/** Those of the landings where people live and nothing is in the way, not even another jetty: in a corner or a narrow channel two can lead to the same tile. */
export function jettiesOf(world: World, landings: readonly Jetty[]): Jetty[] {
  const { isOpen } = watersOf(world);
  const map = world.getMap();
  const isFree = (x: number, y: number) => !world.isBridge(x, y) && !world.getRails().has(x, y);

  const taken = new Set<string>();
  const isWanted = ({ x, y, way }: Jetty): boolean => {
    // Beside a bridge there is no room for the boat.
    if (!isOpen(x + way.x, y + way.y) || ![-1, 0, 1].every((side) => {
      const [bx, by] = [x - side * way.y, y + side * way.x];
      return isFree(bx, by) && isFree(bx + way.x, by + way.y);
    })) return false;
    for (let k = 1; k <= REACH; k++) {
      const [hx, hy] = [x - k * way.x, y - k * way.y];
      const building = map.getBuildings().getBuildingAt(hx, hy);
      if (building !== null) return building.type === 'residential' && !building.abandoned;
      if (world.isWater(hx, hy) || world.getStructureMap().getStructureAt(hx, hy) !== null) return false;
    }
    return false;
  };
  return landings.filter((landing) => {
    const ahead = `${landing.x + landing.way.x},${landing.y + landing.way.y}`;
    if (taken.has(ahead) || !isWanted(landing)) return false;
    taken.add(ahead);
    return true;
  });
}

/** Px of the planks above the water, and how thick they are. */
const DECK = 4.5;
const THICK = 1.6;
/** Tiles from the middle of the beach tile, whose far edge is the line of the water; sailing boats keep a tile away from it. */
const [START, END] = [0.08, 1.05];
const HALF = 0.1;
const POSTS = [0.52, 0.8, END - 0.02];
const POST_TOP = 3;
const PLANKS = 9;

const [WHITE, RED, BLUE, , TEAL] = CAR_COLORS;
export const BOATS = [WHITE, RED, BLUE, TEAL];
const ROWING = { along: 0.84, beside: 0.24, length: 0.2, half: 0.08, rim: 3 };
/** From the bow round one side to the stern, as parts of the length and of half the width. */
const PLAN = [[1, 0], [0.4, 0.85], [-0.3, 1], [-1, 0.6], [-1, -0.6], [-0.3, -1], [0.4, -0.85]] as const;

/** In px from the back corner of the beach tile, at the height of the water. `way` in the picture. `isBehind`: the boat, seen from this side. */
export function jettyShapes(way: TileCoord, boat: number): { pier: Shape[]; rowing: Shape[]; isBehind: boolean } {
  const at = (along: number, across: number, up: number): Point =>
    fracToLocal(0.5 + way.x * along - way.y * across, 0.5 + way.y * along + way.x * across, up);
  const strip = (from: number, to: number, half: number, up: number): Point[] => [at(from, -half, up), at(to, -half, up), at(to, half, up), at(from, half, up)];
  /** The side of the jetty that the viewer sees. */
  const near = way.x - way.y > 0 ? 1 : -1;
  const isEndSeen = way.x + way.y > 0;

  const pier: Shape[] = [{ points: strip(0.5, END, HALF + 0.02, 0), color: SHADOW_COLOR, alpha: 0.2 }];
  const post = (along: number, side: number) => pier.push(
    { points: [at(along, side * HALF, 0), at(along, side * HALF, DECK + POST_TOP)], color: WOOD_DARK, line: 2.2 },
  );
  for (const along of POSTS) post(along, -near);
  // Where the sand rises above the planks they end.
  const sides = [
    ...(isEndSeen ? [[at(END, -HALF, DECK), at(END, HALF, DECK), at(END, HALF, DECK - THICK), at(END, -HALF, DECK - THICK)]] : []),
    [at(START + 0.1, near * HALF, DECK), at(END, near * HALF, DECK), at(END, near * HALF, DECK - THICK), at(START + 0.2, near * HALF, DECK - THICK)],
  ];
  pier.push(...sides.map((points) => ({ points, color: inShade(WOOD, LIGHT.left), outline: true })), { points: strip(START, END, HALF, DECK), color: WOOD, outline: true });
  for (let i = 1; i < PLANKS; i++) {
    const along = START + ((END - START) * i) / PLANKS;
    pier.push({ points: [at(along, -HALF, DECK), at(along, HALF, DECK)], color: WOOD_DARK, line: 0.7, alpha: 0.55 });
  }
  pier.push({ points: strip(START, END, HALF, DECK), color: snowIn(1), snow: boat });
  for (const along of POSTS) post(along, near);

  // On the same side in core from wherever one looks, so it can lie behind the jetty.
  const { along, beside, length, half, rim } = ROWING;
  const hull = (up: number, scale = 1): Point[] => PLAN.map(([a, b]) => at(along + a * length * scale, beside + b * half * scale, up));
  const [top, foot, inside] = [hull(rim), hull(0, 0.8), hull(rim, 0.72)];
  const seat = (a: number): Shape => ({ points: [at(along + a, beside - half * 0.7, rim), at(along + a, beside + half * 0.7, rim)], color: WHITE, line: 1.3 });
  const walls = PLAN.flatMap((_, i): Shape[] => {
    const next = (i + 1) % PLAN.length;
    // Seen from outside the points run the other way round than from inside.
    const isSeen = (top[next].x - top[i].x) * (foot[i].y - top[i].y) - (top[next].y - top[i].y) * (foot[i].x - top[i].x) < 0;
    return isSeen ? [{ points: [top[i], top[next], foot[next], foot[i]], color: inShade(BOATS[boat], LIGHT.left), outline: true }] : [];
  });
  const rowing: Shape[] = [
    { points: hull(0, 1.1), color: SHADOW_COLOR, alpha: 0.2 }, ...walls,
    { points: top, color: BOATS[boat], outline: true }, { points: inside, color: inShade(WOOD, LIGHT.left) }, seat(0.05), seat(-0.08),
  ];
  return { pier, rowing, isBehind: near !== 1 };
}

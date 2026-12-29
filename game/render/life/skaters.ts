/**
 * Who skates once the ice holds: a few people each on small rounds on frozen lakes near homes, and two on the great lake of a park. They only
 * decorate. Where they are follows from the ground, the city and the clock, so nothing of it is saved. Pure.
 */

import type { World } from '../../core/World';
import { createRng } from '../../core/prng';
import type { TileCoord } from '../../types/coordinates';
import { turnOf } from '../cityView';
import { FREEZE, frozenCorners } from '../frozenLakes';
import { jettiesOf, landingsOf, type Jetty } from '../jetties';
import { decoHash } from '../visuals/polygon/decorationPlacement';
import type { ParkPlans } from '../visuals/polygon/parkPlan';
import { courseAt, courseOf, layCourse, type BoatPlace, type Course } from './boatTrips';
import { clamp01 } from './quadWriter';
import { CHILDREN, GROWN_UPS, type Look } from './walkerShape';

/** `dice`: any whole number, for who they are. */
export interface Rink {
  course: Course;
  skaters: number;
  dice: number;
}

/** Tiles from the middle of one round to that of another at least, and from there to a home at most. */
const APART = 6;
const REACH = 8;
/** Tiles from a middle to the shore at most: farther out on a large lake it could take the place of one that people live near. */
const OUT = 4;
const SALT = 107;
/** Half the length and the width of the rounds that are tried, in tiles. The last one fits wherever a middle is, also between jetties. */
const ROUNDS = [[2.6, 1.7], [1.9, 1.3], [1.3, 1], [0.85, 0.85]] as const;
const TRIES = 8;
/** Tiles of ice to each side of a skater. */
const ROOM = 0.3;
/** Of a jetty: so far it reaches from the middle of its tile, and to each side, with its boat and half a skater. */
const JETTY = { long: 1.15, wide: 0.4 } as const;
/** Tiles of a round for each of them. */
const SPACE = 2.4;

/** What changes only with the ground, in tiles of core. */
export interface Ice {
  /** Tiles with ice all round them, near a shore and never close to each other, with the rounds about each that lie on the ice, the largest first. */
  places: readonly (TileCoord & { dice: number; rounds: readonly Course[] })[];
  /** Of all jetties that there could be. */
  landings: readonly Jetty[];
}

const diceOf = ({ x, y }: TileCoord): number => decoHash(x, y, SALT);

export function iceOf(world: World): Ice {
  const terrain = world.getTerrain();
  const [width, height] = [terrain.getWidth(), terrain.getHeight()];
  const frozen = frozenCorners(terrain);
  /** Is all of a tile under ice in winter? */
  const isIce = (x: number, y: number) => {
    const n = y * (width + 1) + x;
    return x >= 0 && y >= 0 && x < width && y < height && frozen[n] + frozen[n + 1] + frozen[n + width + 1] + frozen[n + width + 2] === 4;
  };
  const isAllIce = (x: number, y: number, reach: number) => [-reach, 0, reach].every((dy) => [-reach, 0, reach].every((dx) => isIce(x + dx, y + dy)));
  const around = Array.from({ length: 2 * APART + 1 }, (_, i) => i - APART);
  const dice = Array.from({ length: width * height }, (_, n) => {
    const [x, y] = [n % width, Math.floor(n / width)];
    return isAllIce(x, y, 1) && !isAllIce(x, y, OUT) ? diceOf(turnOf(world).place({ x, y })) : 0;
  });
  // The highest dice of all round them.
  const places = Array.from(dice.keys()).filter((n) => dice[n] > 0).map((n) => ({ x: n % width, y: Math.floor(n / width), dice: dice[n] })).filter((own) =>
    around.every((dy) => around.every((dx) => own.x + dx < 0 || own.x + dx >= width || (dice[(own.y + dy) * width + own.x + dx] ?? 0) <= own.dice)));
  const isOnIce = ({ points }: Course) => points.every(({ x, y }) => [-ROOM, ROOM].every((dy) => [-ROOM, ROOM].every((dx) => isIce(Math.floor(x + dx), Math.floor(y + dy)))));
  return {
    places: places.map((place) => {
      const random = createRng(place.dice);
      const middle = { x: place.x + 0.5, y: place.y + 0.5 };
      return { ...place, rounds: ROUNDS.flatMap(([long, wide]) => Array.from({ length: long === wide ? 1 : TRIES }, () => layCourse(middle, long, wide, long === wide ? 0 : 0.04, random))).filter(isOnIce) };
    }),
    landings: places.length > 0 ? landingsOf(world) : [],
  };
}

/** One at each of the places with somebody living near: the largest round there that nothing is in the way of. */
export function rinksOf(world: World, { places, landings }: Ice): Rink[] {
  const buildings = world.getMap().getBuildings();
  const isHome = (x: number, y: number) => {
    const building = buildings.getBuildingAt(x, y);
    return building?.type === 'residential' && !building.abandoned;
  };
  const around = Array.from({ length: 2 * REACH + 1 }, (_, i) => i - REACH);
  const wanted = places.filter(({ x, y }) => around.some((dy) => around.some((dx) => isHome(x + dx, y + dy))));
  if (wanted.length === 0) return [];

  const jetties = jettiesOf(world, landings);
  const touches = ({ x, y, way }: Jetty, px: number, py: number) => {
    const [dx, dy] = [px - x - 0.5, py - y - 0.5];
    return Math.abs(dx * way.x + dy * way.y) < JETTY.long && Math.abs(dx * way.y - dy * way.x) < JETTY.wide;
  };
  const isFree = (x: number, y: number) => !world.isBridge(x, y) && !world.getRails().has(x, y);
  const isClear = ({ points }: Course) => points.every(({ x, y }) =>
    [-ROOM, ROOM].every((dy) => [-ROOM, ROOM].every((dx) => isFree(Math.floor(x + dx), Math.floor(y + dy)))) && !jetties.some((jetty) => touches(jetty, x, y)));
  return wanted.flatMap(({ dice, rounds }): Rink[] => {
    const course = rounds.find(isClear);
    return course ? [{ course, skaters: Math.max(2, Math.min(4, Math.round(course.length / SPACE))), dice }] : [];
  });
}

/** On the great lake of a park, as `parkDrawing.ts` draws it from every side: a bean between the shore and the island, in the half without the jetty and on one tile only. From the back corner of the lake in the picture. */
export const PARK_TILE = { x: 0, y: 1 } as const;
const PARK_ROUND = courseOf(Array.from({ length: 48 }, (_, i) => {
  const t = (i * 2 * Math.PI) / 48;
  const [angle, far] = [Math.PI + 0.56 * Math.sin(t), 0.86 + 0.24 * Math.cos(t)];
  return { x: 1.5 + far * Math.cos(angle), y: 1.5 + far * Math.sin(angle) };
}));

/** One on every great lake, whose first tile in core is `x`, `y`. */
export const parkRinksOf = (parks: ParkPlans): (Rink & TileCoord)[] => [...parks.values()].filter(({ look, part }) => look === 'lake' && part?.size === 3 && part.x + part.y === 0)
  .map(({ x, y, place }) => ({ x, y, course: PARK_ROUND, skaters: 2, dice: diceOf(place) }));

/** Without what one has in a hand. */
const LOOKS = [...GROWN_UPS, ...CHILDREN].filter(({ umbrella, bag }) => !umbrella && bag === null);
/** Tiles per second, and tiles from one push of a foot to its next. */
const SPEED = 0.55;
const PUSH = 0.9;

export interface Skater { at: BoatPlace; look: Look; /** As for `drawWalker`. */ phase: number; opacity: number }

/** They keep their distance all the way. `clock`: seconds. `snow`: how much of the winter is there. */
export function skatersOn({ course, skaters, dice }: Rink, clock: number, now: { hour: number; snow: number }): Skater[] {
  return Array.from({ length: skaters }, (_, i) => {
    const way = clock * SPEED + (i * course.length) / skaters + dice % 100;
    return { at: courseAt(course, way), look: LOOKS[(dice + i * 7) % LOOKS.length], phase: way / PUSH + i * 0.3, opacity: skaterOpacity(i, now) };
  });
}

/** Hours of the first who comes and goes, and how much later the next one does. */
const DAY = { from: 7, to: 18.4, later: 0.25 } as const;
const FADE_HOURS = 0.1;
/** Share of the winter in which each of them appears once the last water is under the ice. */
const FADE_SNOW = 0.03;
export const skaterOpacity = (i: number, { hour, snow }: { hour: number; snow: number }): number => clamp01(Math.min(
  (hour - DAY.from - i * DAY.later) / FADE_HOURS,
  (DAY.to + i * DAY.later - hour) / FADE_HOURS,
  (snow - FREEZE.to) / FADE_SNOW - 0.4 * i,
));
/** Can anybody be on the ice? */
export const isSkating = (snow: number): boolean => snow > FREEZE.to;

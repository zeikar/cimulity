/** Which of its drawings a structure gets, for those that stand and for those that a tool would build. Pure. */

import { harbourWay, seaLanes, wayOf } from '../core/harbour';
import { hasPowerBeside, type PowerMap } from '../core/PowerMap';
import { isHarbour, isLandmark, structureFootprintSize, type Structure, type StructureType } from '../core/StructureMap';
import { tileVertices, type VertexWrite } from '../core/Terrain';
import { TileType } from '../core/Tile';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { towerOf } from './stationTowers';
import { frontOf, sideOf, streetOf, type PictureSide, type Street } from './streetSides';
import { formOf } from './structureForms';
import type { Turn } from './turn';
import type { StationTower } from './visuals/polygon/centralStationGeometry';
import { formCount } from './visuals/polygon/civicBuildings';
import type { LandmarkLook } from './visuals/polygon/landmarks';
import { decoHash } from './visuals/polygon/decorationPlacement';
import type { ParkGround } from './visuals/polygon/parkDrawing';
import { parkKey, parkPlans, type ParkJoins, type ParkPlan, type ParkPlans, type Spot } from './visuals/polygon/parkPlan';
import { quarterAt } from './visuals/polygon/zoneLooks';

/** What of a structure its look depends on. The anchor is in the picture. */
export type Placed = Pick<Structure, 'id' | 'type' | 'anchor' | 'way'>;

/** What the look depends on beside the type and the variant. */
export interface Place { street: Street; /** Which of the drawings of its type, if there are more than one. */ form?: number; ground?: ParkGround; landmark?: LandmarkLook; tower?: StationTower; /** Where a harbour has its quay. */ water?: PictureSide; /** Where an airport has its terminal. */ terminal?: PictureSide }

/** Which windows are lit is all that differs within a type, a form and a street, so a few drawings serve a whole city. */
const VARIANTS = 4;
const VARIANTS_OF_A_FORM = 2;

export const lookOf = ({ street, form, ground, landmark, tower, water, terminal }: Place): string =>
  (water ? water : terminal ? terminal : ground ? parkLook(ground) : landmark ? `${landmark.front}${landmark.dark ? ' dark' : ''}` : tower ? `${street} ${tower}` : form ? `${street} ${form}` : street);

/** Asked in every frame for each park in view. */
const parkLooks = new WeakMap<ParkGround, string>();
function parkLook(ground: ParkGround): string {
  const { look, part, dark, flowers, halfway, joins, ways, spurs } = ground;
  const known = parkLooks.get(ground) ?? [look, part?.x, part?.y, part?.size, dark, flowers, halfway, joins, ways, spurs].join('|');
  parkLooks.set(ground, known);
  return known;
}

/** A landmark has the lamps of the first one, which stay on until the morning. */
export const variantOf = ({ id }: Placed, { form, ground, landmark }: Place): number => (ground || landmark ? 0 : id % (form === undefined ? VARIANTS : VARIANTS_OF_A_FORM));

/** Structures with the same one share a drawing. */
export const drawingKey = (structure: Placed, place: Place): string => `${structure.type}:${variantOf(structure, place)}:${lookOf(place)}`;

/** What is on every park, those included that a tool would build. `heightAt`: of the ground of a tile of core, as it will be. */
export function parksOf(world: CityView, planned: readonly Structure['anchor'][] = [], heightAt = (x: number, y: number) => coreOf(world).getTerrain().getRenderHeight(x, y)): ParkPlans {
  const structures = coreOf(world).getStructureMap();
  const parks = [...structures.iterStructures()].filter(({ type }) => type === 'park').map(({ id, anchor: { x, y } }) => ({ id, x, y }));
  const map = coreOf(world).getMap();
  return parkPlans([...parks, ...planned.map(({ x, y }, i) => ({ id: structures.getNextId() + i, x, y }))], heightAt, (x, y) => map.getTile(x, y)?.type === TileType.ROAD, coreOf(world).getOrigin());
}

const SAME_FROM_ALL_SIDES: ReadonlySet<StructureType> = new Set(['water_tower', 'wind_turbine', 'solar_farm', 'fusion_plant']);

/** `parks`: `parksOf` the world. Whoever asks for many places gives it, because it takes all parks of the city. */
export function placeOf(world: CityView, structure: Placed, parks?: ParkPlans): Place {
  if (structure.type === 'park') return { street: 'away', ground: parkGround(world, structure.anchor, parks ?? parksOf(world)) };
  const rect = { ...structure.anchor, ...structureFootprintSize(structure.type) };
  if (isLandmark(structure.type)) return { street: 'away', landmark: { front: frontOf(world, rect), dark: !hasPowerBeside(world.getPowerMap(), rect) } };
  if (structure.type === 'central_station') return { street: streetOf(world, rect), tower: towerOf(inCore(world, structure), coreOf(world).getStructureMap().iterStructures()) };
  if (structure.type === 'airport') return { street: 'away', terminal: frontOf(world, rect) };
  if (isHarbour(structure.type)) return { street: 'away', water: sideOf(turnOf(world).way(wayOf(structure))) };
  const street = SAME_FROM_ALL_SIDES.has(structure.type) ? 'away' : streetOf(world, rect);
  const count = formCount(structure.type);
  if (count === 1) return { street };
  const { x, y } = turnOf(world).place(inCore(world, structure).anchor);
  // A water tower belongs to its streets, and its first form to the harbour, the last kind of neighbourhood.
  const form = structure.type === 'water_tower' ? (quarterAt(x, y) + 1) % count : formOf(inCore(world, structure), coreOf(world).getStructureMap().iterStructures(), count);
  return { street, form };
}

/** With its place in core: a form has to stay the same from every side. */
const inCore = (world: CityView, { id, type, anchor }: Placed): Pick<Structure, 'id' | 'type' | 'anchor'> =>
  ({ id, type, anchor: turnOf(world).coreRect({ ...anchor, ...structureFootprintSize(type) }) });

const FLOWERS_SALT = 13;
/** Of a tile, to one side. */
const WINDING = 0.09;

/** Of each plan as last seen, because every frame asks again. */
const grounds = new WeakMap<ParkPlan, { direction: number; ground: ParkGround }>();

function parkGround(world: CityView, { x, y }: TileCoord, parks: ParkPlans): ParkGround {
  const turn = turnOf(world);
  const plan = parks.get(parkKey(turn.coreX(x, y), turn.coreY(x, y)))!;
  // Power comes and goes without a new plan.
  const dark = plan.look === 'fair' ? !hasLight(coreOf(world).getPowerMap(), plan) : undefined;
  const known = grounds.get(plan);
  if (known?.direction === turn.direction && known.ground.dark === dark) return known.ground;
  const ground = { ...turnedGround(turn, plan), dark };
  grounds.set(plan, { direction: turn.direction, ground });
  return ground;
}

/** The lights of a park hang on the streets beside it, as a lamp does. */
export const hasLight = (power: Pick<PowerMap, 'isPowered'>, { beside }: ParkPlan): boolean => beside.some(({ x, y }) => power.isPowered(x, y));

/** The plan is in core, and this is how it lies in the picture. */
export function turnedGround(turn: Turn, { x, y, place, look, part, joins, ways, spurs }: ParkPlan): ParkGround {
  const corner = turn.tile({ x, y });
  const seen = ([u, v]: Spot): Spot => {
    const point = turn.point({ x: x + u, y: y + v });
    // Rounded, or the same path would be another drawing on another tile.
    return [Math.round((point.x - corner.x) * 1000) / 1000, Math.round((point.y - corner.y) * 1000) / 1000];
  };
  // In one order, for the same reason.
  const sorted = <T extends readonly unknown[]>(all: readonly T[]) => [...all].sort((a, b) => (String(a) < String(b) ? -1 : 1));
  // One turn takes the north side to the east.
  const ground: ParkGround = { look, joins: joins.map((_, i) => joins[(i + 4 - turn.direction) % 4]) as unknown as ParkJoins, ways: sorted(ways.map(seen)), spurs: sorted(spurs.map(([from, to]) => [seen(from), seen(to)] as const)) };
  if (look === 'walk' && ways.length === 2 && ways[0][0] + ways[1][0] === 1 && ways[0][1] + ways[1][1] === 1) {
    // A path in the open winds a little, one way on this tile and the other way on the next. That of a narrow strip is straight.
    const [open, across] = ways[0][0] === ways[1][0] ? [joins[1] || joins[3], [1, 0]] : [joins[0] || joins[2], [0, 1]];
    const out = (place.x + place.y) % 2 === 0 ? WINDING : -WINDING;
    if (open) ground.halfway = seen([0.5 + across[0] * out, 0.5 + across[1] * out]);
  }
  if (look === 'walk' || look === 'lawn') return { ...ground, flowers: [0, 1, 0, 2, 3, 0][decoHash(place.x, place.y, FLOWERS_SALT) % 6] };
  if (!part) return ground;
  // From the middle of the scene.
  const half = (part.size - 1) / 2;
  const way = turn.way({ x: part.x - half, y: part.y - half });
  return { ...ground, part: { x: way.x + half, y: way.y + half, size: part.size } };
}

/** What a plan would put up. */
export interface PlannedBuildings {
  readonly type: StructureType;
  /** In core, in the order in which they get their ids. */
  readonly anchors: readonly TileCoord[];
  /** Nothing would be built, for want of a place or of money. */
  readonly refused: boolean;
}

/** One building of a plan as it will stand, with the id it will get, or a park that the plan makes look different. */
export interface Ghost extends Placed {
  readonly place: Place;
  /** Of the ground as it will be. */
  readonly height: number;
  /** What stands on it, if it is a park. */
  readonly park?: ParkPlan;
}

/** Of a drag with more parks none is shown: some of them would seem to be all that it builds. The coloured area says it still. */
export const MOST_GHOSTS = 400;

/** `ground`: the corners that the plan moves, in core. `now`: `parksOf` the world, from whoever has it already. */
export function ghostsOf(world: CityView, { type, anchors, refused }: PlannedBuildings, ground: readonly VertexWrite[] = [], now?: ParkPlans): Ghost[] {
  if (anchors.length > MOST_GHOSTS) return [];
  const turn = turnOf(world);
  const core = coreOf(world);
  const moved = new Map(ground.map(({ vx, vy, height }) => [`${vx},${vy}`, height]));
  // The highest corner, as in Terrain.getRenderHeight.
  const heightAt = (x: number, y: number) => (moved.size === 0 ? core.getTerrain().getRenderHeight(x, y) : Math.max(...tileVertices(x, y).map(([vx, vy]) => moved.get(`${vx},${vy}`) ?? core.getTerrain().getVertexHeight(vx, vy))));
  const parks = type === 'park' ? parksOf(world, anchors, heightAt) : undefined;
  const ghost = (id: number, tile: TileCoord): Ghost => {
    const { x, y } = turn.rect({ ...tile, ...structureFootprintSize(type) });
    const way = (isHarbour(type) && harbourWay(core, tile, seaLanes(core))) || undefined;
    const structure = { id, type, anchor: { x, y }, way };
    return { ...structure, height: heightAt(tile.x, tile.y), place: placeOf(world, structure, parks), park: parks?.get(parkKey(tile.x, tile.y)) };
  };
  const nextId = core.getStructureMap().getNextId();
  return [...(refused || !parks ? [] : changedParks(world, now ?? parksOf(world), parks)).map(({ id, anchor }) => ghost(id, anchor)), ...anchors.map((tile, i) => ghost(nextId + i, tile))];
}

/** Those that stand already and will look different. */
function changedParks(world: CityView, now: ParkPlans, planned: ParkPlans): Structure[] {
  const isSame = (a: unknown, b: unknown): boolean => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => isSame(value, b[i])));
  const shape = ({ look, part, joins, ways, spurs, hasLamp }: ParkPlan) => [look, part?.x, part?.y, part?.size, joins, ways, spurs, hasLamp];
  return [...coreOf(world).getStructureMap().iterStructures()].filter(({ type, anchor: { x, y } }) => type === 'park' && !isSame(shape(now.get(parkKey(x, y))!), shape(planned.get(parkKey(x, y))!)));
}

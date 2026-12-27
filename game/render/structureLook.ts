/** Which of its drawings a structure gets, for those that stand and for those that a tool would build. Pure. */

import { harbourWay, seaLanes, wayOf } from '../core/harbour';
import { hasPowerBeside } from '../core/PowerMap';
import { isHarbour, isLandmark, structureFootprintSize, type Structure, type StructureType } from '../core/StructureMap';
import { tileVertices, type VertexWrite } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { towerOf } from './stationTowers';
import { frontOf, sideOf, streetOf, type PictureSide, type Street } from './streetSides';
import { formOf } from './structureForms';
import type { StationTower } from './visuals/polygon/centralStationGeometry';
import { formCount } from './visuals/polygon/civicBuildings';
import type { LandmarkLook } from './visuals/polygon/landmarks';
import { parkJoins, parkKey, parkPlans, type ParkPlan, type ParkPlans } from './visuals/polygon/decorationPlacement';
import type { ParkGround } from './visuals/polygon/parkDrawing';
import { quarterAt } from './visuals/polygon/zoneLooks';

/** What of a structure its look depends on. The anchor is in the picture. */
export type Placed = Pick<Structure, 'id' | 'type' | 'anchor' | 'way'>;

/** What the look depends on beside the type and the variant. */
export interface Place { street: Street; /** Which of the drawings of its type, if there are more than one. */ form?: number; ground?: ParkGround; landmark?: LandmarkLook; tower?: StationTower; /** Where a harbour has its quay. */ water?: PictureSide; /** Where an airport has its terminal. */ terminal?: PictureSide }

/** Which windows are lit is all that differs within a type, a form and a street, so a few drawings serve a whole city. */
const VARIANTS = 4;
const VARIANTS_OF_A_FORM = 2;

export const lookOf = ({ street, form, ground, landmark, tower, water, terminal }: Place): string =>
  (water ? water : terminal ? terminal : ground ? [ground.look, ground.quarter?.x, ground.quarter?.y, ground.dark, ...ground.joins].join() : landmark ? `${landmark.front}${landmark.dark ? ' dark' : ''}` : tower ? `${street} ${tower}` : form ? `${street} ${form}` : street);

/** A landmark has the lamps of the first one, which stay on until the morning. */
export const variantOf = ({ id }: Placed, { form, ground, landmark }: Place): number => (ground || landmark ? 0 : id % (form === undefined ? VARIANTS : VARIANTS_OF_A_FORM));

/** Structures with the same one share a drawing. */
export const drawingKey = (structure: Placed, place: Place): string => `${structure.type}:${variantOf(structure, place)}:${lookOf(place)}`;

/** What is on every park, those included that a tool would build. `heightAt`: of the ground of a tile of core, as it will be. */
export function parksOf(world: CityView, planned: readonly Structure['anchor'][] = [], heightAt = (x: number, y: number) => coreOf(world).getTerrain().getRenderHeight(x, y)): ParkPlans {
  const structures = coreOf(world).getStructureMap();
  const parks = [...structures.iterStructures()].filter(({ type }) => type === 'park').map(({ id, anchor: { x, y } }) => ({ id, x, y }));
  return parkPlans([...parks, ...planned.map(({ x, y }, i) => ({ id: structures.getNextId() + i, x, y }))], heightAt);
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
  const { x, y } = inCore(world, structure).anchor;
  // A water tower belongs to its streets, and its first form to the harbour, the last kind of neighbourhood.
  const form = structure.type === 'water_tower' ? (quarterAt(x, y) + 1) % count : formOf(inCore(world, structure), coreOf(world).getStructureMap().iterStructures(), count);
  return { street, form };
}

/** With its place in core: a form has to stay the same from every side. */
const inCore = (world: CityView, { id, type, anchor }: Placed): Pick<Structure, 'id' | 'type' | 'anchor'> =>
  ({ id, type, anchor: turnOf(world).coreRect({ ...anchor, ...structureFootprintSize(type) }) });

/** The look follows the place in core; the open sides are those of the picture. */
function parkGround(world: CityView, { x, y }: TileCoord, parks: ParkPlans): ParkGround {
  const turn = turnOf(world);
  const planAt = (px: number, py: number) => parks.get(parkKey(turn.coreX(px, py), turn.coreY(px, py)));
  const { look, quarter } = planAt(x, y)!;
  const joins = parkJoins(x, y, (px, py) => planAt(px, py) !== undefined);
  if (!quarter) return { look, joins };
  // From the middle of the block.
  const way = turn.way({ x: quarter.x - 0.5, y: quarter.y - 0.5 });
  const seen = { x: way.x + 0.5, y: way.y + 0.5 };
  return { look, joins, quarter: seen, dark: look === 'fair' && !hasPowerBeside(world.getPowerMap(), { x: x - seen.x, y: y - seen.y, w: 2, h: 2 }) };
}

/** What a plan would put up. */
export interface PlannedBuildings {
  readonly type: StructureType;
  /** In core, in the order in which they get their ids. */
  readonly anchors: readonly TileCoord[];
  /** Nothing would be built, for want of a place or of money. */
  readonly refused: boolean;
}

/** One building of a plan as it will stand, with the id it will get, or a park that the plan makes a part of a large one. */
export interface Ghost extends Placed {
  readonly place: Place;
  /** Of the ground as it will be. */
  readonly height: number;
  /** What stands on it, if it is a park. */
  readonly park?: ParkPlan;
}

/** Of a drag with more parks none is shown: some of them would seem to be all that it builds. The coloured area says it still. */
export const MOST_GHOSTS = 400;

/** `ground`: the corners that the plan moves, in core. */
export function ghostsOf(world: CityView, { type, anchors, refused }: PlannedBuildings, ground: readonly VertexWrite[] = []): Ghost[] {
  if (anchors.length > MOST_GHOSTS) return [];
  const turn = turnOf(world);
  const core = coreOf(world);
  const moved = new Map(ground.map(({ vx, vy, height }) => [`${vx},${vy}`, height]));
  // The highest corner, as in Terrain.getRenderHeight.
  const heightAt = (x: number, y: number) => Math.max(...tileVertices(x, y).map(([vx, vy]) => moved.get(`${vx},${vy}`) ?? core.getTerrain().getVertexHeight(vx, vy)));
  const parks = type === 'park' ? parksOf(world, anchors, heightAt) : undefined;
  const ghost = (id: number, tile: TileCoord): Ghost => {
    const { x, y } = turn.rect({ ...tile, ...structureFootprintSize(type) });
    const way = (isHarbour(type) && harbourWay(core, tile, seaLanes(core))) || undefined;
    const structure = { id, type, anchor: { x, y }, way };
    return { ...structure, height: heightAt(tile.x, tile.y), place: placeOf(world, structure, parks), park: parks?.get(parkKey(tile.x, tile.y)) };
  };
  const nextId = core.getStructureMap().getNextId();
  return [...(refused ? [] : changedParks(world, parks)).map(({ id, anchor }) => ghost(id, anchor)), ...anchors.map((tile, i) => ghost(nextId + i, tile))];
}

/** Those that stand already and will be part of a large park. */
function changedParks(world: CityView, planned: ParkPlans | undefined): Structure[] {
  if (!planned) return [];
  const now = parksOf(world);
  return [...coreOf(world).getStructureMap().iterStructures()].filter(({ anchor: { x, y } }) => now.get(parkKey(x, y))?.look !== planned.get(parkKey(x, y))?.look);
}

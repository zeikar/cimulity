/** Which of its drawings a structure gets, for those that stand and for those that a tool would build. Pure. */

import { SEA_LEVEL } from '../core/Terrain';
import { TileType } from '../core/Tile';
import { hasPowerBeside } from '../core/PowerMap';
import { isLandmark, structureRect, type Structure, type StructureType } from '../core/StructureMap';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { towerOf } from './stationTowers';
import { frontOf, streetOf, type Street } from './streetSides';
import type { StationTower } from './visuals/polygon/centralStationGeometry';
import type { ParkGround } from './visuals/polygon/civicBuildings';
import type { DamShape } from './visuals/polygon/hydroDam';
import type { LandmarkLook } from './visuals/polygon/landmarks';
import { parkJoins, parkPlan, type ParkPlan } from './visuals/polygon/decorationPlacement';

/** What of a structure its look depends on. The tiles are those of the picture. */
export type Placed = Pick<Structure, 'id' | 'type' | 'anchor' | 'footprint'>;

/** What the look depends on beside the type and the variant. */
export interface Place { street: Street; ground?: ParkGround; landmark?: LandmarkLook; tower?: StationTower; dam?: DamShape }

/** Which windows are lit is all that differs within a type and a street, so a few drawings serve a whole city. */
const VARIANTS = 4;

export const lookOf = ({ street, ground, landmark, tower, dam }: Place): string =>
  (ground ? [ground.look, ...ground.joins].join() : landmark ? `${landmark.front}${landmark.dark ? ' dark' : ''}` : tower ? `${street} ${tower}` : dam ? `${dam.along}${dam.length}` : street);

/** The height that a structure is drawn at, on ground `height` steps high. A dam stands in the water, however high its banks are. */
export const baseOf = (type: StructureType, height: number): number => (type === 'hydro_dam' ? SEA_LEVEL : height);

/** A landmark has the lamps of the first one, which stay on until the morning. */
export const variantOf = ({ id }: Placed, { ground, landmark }: Place): number => (ground || landmark ? 0 : id % VARIANTS);

/** Structures with the same one share a drawing. */
export const drawingKey = (structure: Placed, place: Place): string => `${structure.type}:${variantOf(structure, place)}:${lookOf(place)}`;

/** Asked for a tile of core. */
type IsPark = (x: number, y: number) => boolean;

const standingParks = (world: CityView): IsPark => (x, y) => coreOf(world).getMap().getTile(x, y)?.type === TileType.PARK;

const SAME_FROM_ALL_SIDES: ReadonlySet<StructureType> = new Set(['water_tower', 'wind_turbine', 'solar_farm', 'fusion_plant']);

export function placeOf(world: CityView, structure: Placed, isPark = standingParks(world)): Place {
  if (structure.type === 'park') return { street: 'away', ground: parkGround(world, structure, isPark) };
  const rect = structureRect(structure);
  if (structure.type === 'hydro_dam') return { street: 'away', dam: { along: rect.w > rect.h ? 'x' : 'y', length: Math.max(rect.w, rect.h) } };
  if (isLandmark(structure.type)) return { street: 'away', landmark: { front: frontOf(world, rect), dark: !hasPowerBeside(world.getPowerMap(), rect) } };
  if (structure.type === 'central_station') return { street: streetOf(world, rect), tower: towerOf(structure, world.getStructureMap().iterStructures()) };
  return { street: SAME_FROM_ALL_SIDES.has(structure.type) ? 'away' : streetOf(world, rect) };
}

/** The look follows the place in core; the open sides are those of the picture. */
function parkGround(world: CityView, { id, anchor }: Placed, isPark: IsPark): ParkGround {
  const turn = turnOf(world);
  const { x, y } = turn.coreTile(anchor);
  return { look: parkPlan(x, y, id, isPark).look, joins: parkJoins(anchor.x, anchor.y, (px, py) => isPark(turn.coreX(px, py), turn.coreY(px, py))) };
}

/** What a plan would put up. */
export interface PlannedBuildings {
  readonly type: StructureType;
  /** The ground of each in core, in the order in which they get their ids. */
  readonly footprints: readonly (readonly TileCoord[])[];
  /** Nothing would be built, for want of a place or of money. */
  readonly refused: boolean;
}

/** One building of a plan as it will stand, with the id it will get. */
export interface Ghost extends Placed {
  readonly place: Place;
  /** What stands on it, if it is a park. */
  readonly park?: ParkPlan;
}

/** Of a drag with more parks none is shown: some of them would seem to be all that it builds. The coloured area says it still. */
export const MOST_GHOSTS = 400;

export function ghostsOf(world: CityView, { type, footprints }: PlannedBuildings): Ghost[] {
  if (footprints.length > MOST_GHOSTS) return [];
  const turn = turnOf(world);
  const nextId = coreOf(world).getStructureMap().getNextId();
  const stands = standingParks(world);
  const planned = new Set(footprints.map(([{ x, y }]) => `${x},${y}`));
  const isPark: IsPark = (x, y) => stands(x, y) || planned.has(`${x},${y}`);
  return footprints.map((cells, i) => {
    const [tile] = cells;
    const footprint = cells.map((cell) => turn.tile(cell));
    const { x, y } = structureRect({ footprint });
    const structure = { id: nextId + i, type, anchor: { x, y }, footprint };
    return { ...structure, place: placeOf(world, structure, isPark), park: type === 'park' ? parkPlan(tile.x, tile.y, structure.id, isPark) : undefined };
  });
}

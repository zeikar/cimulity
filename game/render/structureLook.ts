/** Which of its drawings a structure gets, for those that stand and for those that a tool would build. Pure. */

import { TileType } from '../core/Tile';
import { harbourWay, seaLanes, wayOf } from '../core/harbour';
import { hasPowerBeside } from '../core/PowerMap';
import { isHarbour, isLandmark, structureFootprintSize, type Structure, type StructureType } from '../core/StructureMap';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { towerOf } from './stationTowers';
import { frontOf, sideOf, streetOf, type PictureSide, type Street } from './streetSides';
import { formOf } from './structureForms';
import type { StationTower } from './visuals/polygon/centralStationGeometry';
import { formCount } from './visuals/polygon/civicBuildings';
import type { LandmarkLook } from './visuals/polygon/landmarks';
import { parkJoins, parkPlan, type ParkPlan } from './visuals/polygon/decorationPlacement';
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
  (water ? water : terminal ? terminal : ground ? [ground.look, ...ground.joins].join() : landmark ? `${landmark.front}${landmark.dark ? ' dark' : ''}` : tower ? `${street} ${tower}` : form ? `${street} ${form}` : street);

/** A landmark has the lamps of the first one, which stay on until the morning. */
export const variantOf = ({ id }: Placed, { form, ground, landmark }: Place): number => (ground || landmark ? 0 : id % (form === undefined ? VARIANTS : VARIANTS_OF_A_FORM));

/** Structures with the same one share a drawing. */
export const drawingKey = (structure: Placed, place: Place): string => `${structure.type}:${variantOf(structure, place)}:${lookOf(place)}`;

/** Asked for a tile of core. */
type IsPark = (x: number, y: number) => boolean;

const standingParks = (world: CityView): IsPark => (x, y) => coreOf(world).getMap().getTile(x, y)?.type === TileType.PARK;

const SAME_FROM_ALL_SIDES: ReadonlySet<StructureType> = new Set(['water_tower', 'wind_turbine', 'solar_farm', 'fusion_plant']);

export function placeOf(world: CityView, structure: Placed, isPark = standingParks(world)): Place {
  if (structure.type === 'park') return { street: 'away', ground: parkGround(world, structure, isPark) };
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
function parkGround(world: CityView, { id, anchor }: Placed, isPark: IsPark): ParkGround {
  const turn = turnOf(world);
  const { x, y } = turn.coreTile(anchor);
  return { look: parkPlan(x, y, id, isPark).look, joins: parkJoins(anchor.x, anchor.y, (px, py) => isPark(turn.coreX(px, py), turn.coreY(px, py))) };
}

/** What a plan would put up. */
export interface PlannedBuildings {
  readonly type: StructureType;
  /** In core, in the order in which they get their ids. */
  readonly anchors: readonly TileCoord[];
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

export function ghostsOf(world: CityView, { type, anchors }: PlannedBuildings): Ghost[] {
  if (anchors.length > MOST_GHOSTS) return [];
  const turn = turnOf(world);
  const nextId = coreOf(world).getStructureMap().getNextId();
  const stands = standingParks(world);
  const planned = new Set(anchors.map(({ x, y }) => `${x},${y}`));
  const isPark: IsPark = (x, y) => stands(x, y) || planned.has(`${x},${y}`);
  return anchors.map((tile, i) => {
    const { x, y } = turn.rect({ ...tile, ...structureFootprintSize(type) });
    const way = (isHarbour(type) && harbourWay(coreOf(world), tile, seaLanes(coreOf(world)))) || undefined;
    const structure = { id: nextId + i, type, anchor: { x, y }, way };
    return { ...structure, place: placeOf(world, structure, isPark), park: type === 'park' ? parkPlan(tile.x, tile.y, structure.id, isPark) : undefined };
  });
}

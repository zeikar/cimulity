/** What of a city is a sight, and where one of each stands, and what one can call a building by its look. Nothing of it is kept: it follows from the city as it is now. Pure. */

import { bridgeSpans } from '../core/bridgeSpans';
import { isSkyscraper, type Building } from '../core/Building';
import { lotBboxOf } from '../core/buildingFootprint';
import { ZONE_MAX_LEVEL } from '../core/growthConstants';
import { structureFootprintSize } from '../core/StructureMap';
import type { World } from '../core/World';
import { extendStructureToward } from '../core/zoneGrowth';
import type { TileCoord } from '../types/coordinates';
import { turnOf } from './cityView';
import { parksOf } from './structureLook';
import { towerForms } from './towerForms';
import { parkKey } from './visuals/polygon/parkPlan';
import { FACTORIES, FACTORY_LEVEL, FORMS, GARDEN_TOWER, SIGNATURE, TWINS, zoneLookOf, type Charm, type ZoneLook } from './visuals/polygon/zoneBuildings';

/** Of each quarter, in the order of the quarters. */
export const SIGNATURE_TOWERS = ['gables', 'terraces', 'jar', 'liner'] as const;
/** In the order of their forms, which begin at `FORMS`: see skyscrapersLarge.ts. */
export const LARGE_TOWERS = ['pagoda', 'crown', 'cylinders', 'twist', 'boxes', 'hole', 'bud'] as const;
const PLACED = ['harbour', 'ferry_terminal', 'airport', 'botanical_garden', 'sky_tower', 'fusion_plant'] as const;
export const SIGHTS = [
  'cinema', 'hotel', 'store', 'bank', 'fair', 'lake',
  'truss', 'cable-stayed', 'suspension', ...PLACED,
  ...SIGNATURE_TOWERS, ...LARGE_TOWERS, 'twins', 'garden_tower',
] as const;
export type Sight = (typeof SIGHTS)[number];

/** What one can call a building by its look. Some are too common to be a sight. */
export type BuildingName = Sight | 'market' | (typeof FACTORIES)[number] | Charm;

/** A department store before this level is a market hall. */
export const STORE_LEVEL = 4;

export function towerSight({ form, quarter }: Pick<ZoneLook, 'form' | 'quarter'>): Sight | undefined {
  if (form === TWINS) return 'twins';
  if (form === GARDEN_TOWER) return 'garden_tower';
  return form === SIGNATURE ? SIGNATURE_TOWERS[quarter] : LARGE_TOWERS[form - FORMS];
}

/** Undefined for one like any other, and for an abandoned one: boarded up, it is nothing to see. `form`: that of a tower, see towerForms. */
function nameOf(world: World, building: Building, form: number | undefined): BuildingName | undefined {
  if (building.abandoned) return undefined;
  const look = zoneLookOf({ ...building, turn: turnOf(world), form });
  if (isSkyscraper(look)) return towerSight(look);
  if (look.type === 'industrial') return look.level >= FACTORY_LEVEL ? FACTORIES[look.form] : undefined;
  if (look.charm) return look.charm;
  return look.trade === 'store' && look.density === 0 && look.level < STORE_LEVEL ? 'market' : look.trade;
}

/** Of the building on `tile`. */
export function buildingNameAt(world: World, { x, y }: TileCoord): BuildingName | undefined {
  const building = world.getMap().getBuildings().getBuildingAt(x, y);
  return building ? nameOf(world, building, isSkyscraper(building) ? towerForms(world).get(building.id) : undefined) : undefined;
}

/** Whether the next step, a deeper building or the next level, makes something else of a building with a name. What comes after the last level the land decides, and the info of a skyscraper says it. */
export function losesNameNext(world: World, { x, y }: TileCoord): boolean {
  const building = world.getMap().getBuildings().getBuildingAt(x, y);
  if (!building) return false;
  const deeper = extendStructureToward(building.structureRect, lotBboxOf(building.footprint), building.frontage);
  if (deeper === null && building.level === ZONE_MAX_LEVEL) return false;
  const next = deeper ? { ...building, structureRect: deeper } : { ...building, level: building.level + 1 };
  // The form is only that of towers, which stand on the last level and are as deep as their land.
  const name = nameOf(world, building, undefined);
  return name !== undefined && nameOf(world, next, undefined) !== name;
}

/** The place of the first of each that the city has. */
export function sightsOf(world: World): ReadonlyMap<Sight, TileCoord> {
  const found = new Map<Sight, TileCoord>();
  const add = (sight: Sight | undefined, tile: TileCoord): void => { if (sight && !found.has(sight)) found.set(sight, tile); };
  const isSight = (name: BuildingName | undefined): name is Sight => SIGHTS.some((sight) => sight === name);

  const forms = towerForms(world);
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    const { x, y } = building.structureRect, name = nameOf(world, building, forms.get(building.id));
    if (isSight(name)) add(name, { x, y });
  }
  for (const { type, anchor } of world.getStructureMap().iterStructures()) {
    const { w, h } = structureFootprintSize(type);
    add(PLACED.find((placed) => placed === type), { x: anchor.x + (w >> 1), y: anchor.y + (h >> 1) });
  }
  for (const { x, y, look, part } of parksOf(world).values()) {
    if (part?.size === 3 && part.x === 1 && part.y === 1) add('lake', { x, y });
    if (part && look === 'fair') add('fair', { x, y });
  }
  for (const { kind, tiles } of bridgeSpans(world)) add(kind, tiles[tiles.length >> 1]);
  return found;
}

/** All ground of the sight that stands on `tile`: a park scene and a bridge are larger than what was placed there. */
export function sightTiles(world: World, tile: TileCoord): ReadonlyArray<TileCoord> {
  const part = parksOf(world).get(parkKey(tile.x, tile.y))?.part;
  if (part) return Array.from({ length: part.size ** 2 }, (_, i) => ({ x: tile.x - part.x + (i % part.size), y: tile.y - part.y + Math.floor(i / part.size) }));
  const owner = world.getMap().getBuildings().getBuildingAt(tile.x, tile.y) ?? world.getStructureMap().getStructureAt(tile.x, tile.y);
  return owner?.footprint ?? bridgeSpans(world).find(({ tiles }) => tiles.some(({ x, y }) => x === tile.x && y === tile.y))?.tiles ?? [tile];
}

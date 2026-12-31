/**
 * Tile data model and types
 */

/**
 * Tile terrain types (extensible for MVP-1)
 */
export enum TileType {
  GRASS = 'grass',
  DIRT = 'dirt',
  ROAD = 'road',
  ZONE_RESIDENTIAL = 'zone_residential',
  ZONE_COMMERCIAL = 'zone_commercial',
  ZONE_INDUSTRIAL = 'zone_industrial',
  POWER_PLANT = 'power_plant',
  WIND_TURBINE = 'wind_turbine',
  SOLAR_FARM = 'solar_farm',
  NUCLEAR_PLANT = 'nuclear_plant',
  FUSION_PLANT = 'fusion_plant',
  WATER_TOWER = 'water_tower',
  POLICE_STATION = 'police_station',
  FIRE_STATION = 'fire_station',
  HOSPITAL = 'hospital',
  SCHOOL = 'school',
  PARK = 'park',
  CENTRAL_STATION = 'central_station',
  BOTANICAL_GARDEN = 'botanical_garden',
  SKY_TOWER = 'sky_tower',
  HARBOUR = 'harbour',
  FERRY_TERMINAL = 'ferry_terminal',
  AIRPORT = 'airport',
}

/**
 * Immutable tile data structure.
 * Elevation is no longer stored here — use `Terrain.getTileElevation(x, y)`
 * as the single source of truth for a tile's height.
 */
export interface Tile {
  readonly x: number;
  readonly y: number;
  readonly type: TileType;
  readonly level: number; // Always 0, and nothing reads it: a building has its own level
}

/**
 * Factory function to create tiles
 */
export function createTile(x: number, y: number, type: TileType = TileType.GRASS, level: number = 0): Tile {
  return { x, y, type, level };
}

/** The use of a zone. */
export type ZoneTileType = TileType.ZONE_RESIDENTIAL | TileType.ZONE_COMMERCIAL | TileType.ZONE_INDUSTRIAL;

/** Zone tile types — single source of truth for zone membership checks. */
export const ZONE_TYPES: ReadonlySet<TileType> = new Set([
  TileType.ZONE_RESIDENTIAL,
  TileType.ZONE_COMMERCIAL,
  TileType.ZONE_INDUSTRIAL,
]);

export function isZoneType(type: TileType): boolean {
  return ZONE_TYPES.has(type);
}

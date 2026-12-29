/**
 * Shared tile color palette.
 * Pure arithmetic — no Pixi imports.
 */

import type { TileType } from '@/game/core/Tile';
import { SEA_LEVEL } from '@/game/core/Terrain';
import { AIRPORT, FERRY, FIRE, FUSION, HARBOUR, HOSPITAL, NUCLEAR, POLICE, SOLAR, STATION, WATER_TOWER, WIND } from './style/buildingColors';
import { BACKGROUND, DIRT, GRASS, ROAD, WATER, ZONES } from './style/groundColors';

/** Canonical water color — single source of truth for elevation-derived water rendering. */
export const WATER_COLOR = WATER.base;

/** Around the map, and behind the canvas until the map is drawn. */
export const BACKGROUND_COLOR = BACKGROUND;

/** Base fill color per tile type; of a placed building it is the colour of its preview, its ground is paved. */
export const TILE_COLORS: Record<TileType, number> = {
  grass: GRASS.base,
  dirt: DIRT.base,
  road: ROAD.asphalt,
  power_plant: 0x8d92a0,
  wind_turbine: WIND.blade,
  solar_farm: SOLAR.cell,
  nuclear_plant: NUCLEAR.dome,
  fusion_plant: FUSION.glow,
  water_tower: WATER_TOWER.tankDark,
  police_station: POLICE.blue,
  fire_station: FIRE.red,
  hospital: HOSPITAL.teal,
  school: 0x9a78d6,
  park: 0x5a9a4a,
  central_station: STATION.wall,
  harbour: HARBOUR.roof,
  ferry_terminal: FERRY.roof,
  airport: AIRPORT.roof,
  botanical_garden: 0x7accc8,
  sky_tower: 0xe8604c,
  ...ZONES,
};

/**
 * Are these corner heights renderable as water for the given tile type?
 *
 * Mirrors `tileFillColor`'s water branch (grass + elevation ≤ SEA_LEVEL) but
 * applied to an arbitrary set of corner heights — used by the per-triangle
 * "all corners submerged" check in `DiamondTileVisual`. The grass gate
 * matches the palette contract: only grass tiles ever render as water.
 * Roads, zones, and dirt above sea level keep their own color even if
 * MIN-of-4 corner heights drop them to sea level.
 */
export function cornersRenderAsWater(type: TileType, cornerHeights: readonly number[]): boolean {
  if (type !== 'grass') return false;
  for (const h of cornerHeights) if (h > SEA_LEVEL) return false;
  return cornerHeights.length > 0;
}

/** Fill colour of a tile: grass at or below sea level is water, whatever its own colour. */
export function tileFillColor(type: TileType, tileElevation: number): number {
  return type === 'grass' && tileElevation <= SEA_LEVEL ? WATER_COLOR : TILE_COLORS[type];
}

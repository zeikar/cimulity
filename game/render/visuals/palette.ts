/**
 * Shared tile color palette and level-lerp helper.
 * Pure arithmetic — no Pixi imports.
 */

import type { TileType } from '@/game/core/Tile';
import { isZoneType } from '@/game/core/Tile';
import { ZONE_MAX_LEVEL } from '@/game/core/World';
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

/**
 * Compute fill color for a tile.
 * Elevation-derived water: GRASS tiles at or below SEA_LEVEL render as water.
 * Non-zone tiles return the exact base color.
 * Zone tiles interpolate toward white as level grows — brighter = more developed.
 * K=0.6 caps lightening so max level is clearly lighter but not pure white.
 */
export function tileFillColor(type: TileType, level: number, tileElevation: number): number {
  // Elevation-derived water: GRASS at or below sea level is visually water.
  if (type === 'grass' && tileElevation <= SEA_LEVEL) return WATER_COLOR;
  const base = TILE_COLORS[type];
  if (!isZoneType(type)) return base;

  const K = 0.6;
  const t = Math.min(Math.max(level / ZONE_MAX_LEVEL, 0), 1);
  const r = (base >> 16) & 0xff;
  const g = (base >> 8) & 0xff;
  const b = base & 0xff;
  const r2 = Math.round(r + (255 - r) * t * K);
  const g2 = Math.round(g + (255 - g) * t * K);
  const b2 = Math.round(b + (255 - b) * t * K);
  return (r2 << 16) | (g2 << 8) | b2;
}

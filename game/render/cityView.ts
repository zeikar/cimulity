/** The city as the renderers read it: what of a `World` a picture needs, and read-only. */

import type { Building } from '../core/Building';
import type { GameMap } from '../core/Map';
import type { RailMap } from '../core/railway';
import type { StructureMap } from '../core/StructureMap';
import type { Terrain } from '../core/Terrain';
import type { Tile } from '../core/Tile';
import type { World } from '../core/World';

export type TerrainView = Pick<Terrain,
  'getWidth' | 'getHeight' | 'getVertexHeight' | 'getTileCornerHeights' | 'getTileElevation' | 'getRenderHeight' | 'isFlatTile' | 'isCoplanarTile'>;

export type BuildingView = Readonly<Omit<Building, 'age'>>;

export interface BuildingsView {
  getBuilding(id: number): BuildingView | null;
  getBuildingAt(x: number, y: number): BuildingView | null;
  iterBuildings(): Iterable<BuildingView>;
}

export interface MapView extends Pick<GameMap, 'getWidth' | 'getHeight'> {
  /** Without its place, which the caller knows. */
  getTile(x: number, y: number): Pick<Tile, 'type' | 'level'> | null;
  getBuildings(): BuildingsView;
}

export interface CityView extends Pick<World, 'isWater' | 'getMilestone' | 'getLaborMarket' | 'recomputeLandValueIfDirty' | 'getTerrainRevision'> {
  getTerrain(): TerrainView;
  getMap(): MapView;
  getStructureMap(): Pick<StructureMap, 'getStructure' | 'getStructureAt' | 'iterStructures'>;
  getRails(): Pick<RailMap, 'has'>;
  getPowerMap(): { isPowered(x: number, y: number): boolean };
  getWaterMap(): { isWatered(x: number, y: number): boolean };
  getTrafficMap(): { getCongestion(x: number, y: number): number };
  getLandValue(): { getValue(x: number, y: number): number };
}

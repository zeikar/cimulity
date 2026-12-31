/**
 * Visual interface contracts for terrain tiles and buildings.
 * Type-only — no runtime exports.
 *
 * In Pixi 8, Container is the base scene-graph node (DisplayObject was removed).
 */

import type { Horizon } from '../horizon';
import type { Container, GraphicsContext } from 'pixi.js';
import type { TileType } from '@/game/core/Tile';
import type { BuildingType } from '@/game/core/Building';
import type { Frontage, Rect } from '@/game/core/buildingFootprint';
import type { CornerHeights } from '../terrain/tileCornerHeights';
import type { Street } from '../streetSides';
import type { Turn } from '../turn';
import type { Silhouette } from '../buildingPick';
import type { Mass } from './polygon/buildingKit';
import type { Front } from './polygon/roadDrawing';

export interface TileVisualInput {
  x: number;
  y: number;
  type: TileType;
  /** Raw tile elevation (integer steps). Used to derive water appearance for GRASS tiles at or below SEA_LEVEL. */
  tileElevation: number;
  /** Pre-projected elevation height. Renderer populates via world.getTerrain().getRenderHeight(x,y). Test fixtures may omit (treated as 0). */
  renderHeight?: number;
  cornerHeights?: CornerHeights;
  /** Height of the corner of the ground `dx`, `dy` tiles from the top corner of this one, for soft slopes and round shores. */
  vertexHeight?: (dx: number, dy: number) => number;
  /** From which side the city is seen, because crossings and beaches follow the place in core. Test fixtures may omit it. */
  turn?: Turn;
  /**
   * Road auto-tile neighbourhood probe: returns true iff the tile at offset
   * (dx, dy) is a ROAD. Supplied by the renderer for ROAD tiles only
   * (auto-tiling); omitted for other tile types and test fixtures (a missing
   * probe yields an `isolated` road). Pure read — the visual never mutates
   * core through it.
   */
  roadNeighbors?: (dx: number, dy: number) => boolean;
  /**
   * Developed-land neighbourhood probe: supplied by the renderer for ROAD
   * tiles only; true iff the neighbour at (dx, dy) is DEVELOPED land = a zone
   * tile OR any player-placed structure tile (POWER_PLANT, WATER_TOWER,
   * POLICE_STATION, FIRE_STATION, HOSPITAL, SCHOOL, PARK, CENTRAL_STATION);
   * OOB → false. Drives the road-tile sidewalk apron. Pure read, never mutates core.
   */
  developedNeighbors?: (dx: number, dy: number) => boolean;
  /** Of a road: its pavement is of concrete, as it runs among factories. */
  amongPlants?: boolean;
  /** What stands on the neighbour at (dx, dy), for the green edge of a street. For ROAD tiles only. */
  fronts?: (dx: number, dy: number) => Front | null;
  /** Is the tile at offset (dx, dy) of the same zone? For the line round an area. Only of ZONE tiles without a building: one of a lot looks like its yard. */
  sameZone?: (dx: number, dy: number) => boolean;
  /** Part of a long bridge: a slim deck, on the piers and cables that BridgeRenderer draws. */
  slimDeck?: boolean;
  /** Of a zone: the mark for ground too steep to build on lies here. */
  slopeMark?: boolean;
}

export interface BuildingVisualInput {
  buildingId: number;
  type: BuildingType;
  level: number;
  density: 0 | 1 | 2;
  /** Pre-projected elevation height. Renderer populates via world.getTerrain().getRenderHeight(x,y). Test fixtures may omit (treated as 0). */
  renderHeight?: number;
  // Sub-rect of the lot where the actual building geometry stands; the building visual reads from this. Lot cells outside structureRect are yards.
  structureRect: Rect;
  /** The side it does not grow on, in core: its look is that of the place there. */
  frontage: Frontage;
  /** From which side the city is seen, because the look follows the place in core. Test fixtures may omit it. */
  turn?: Turn;
  /** Of a skyscraper or a tower of homes, from `towerForms`. */
  form?: number;
  /** The walls that look at a street. */
  street: Street;
  /** Ground before it that hides its foot, in world px. */
  horizon?: Horizon | null;
  /** Render reads core state; muted derelict variant when true. */
  abandoned: boolean;
  /** Windows are dark when false. */
  powered: boolean;
}

export interface TerrainTileVisual {
  readonly layer: 'terrain';
  mount(input: TileVisualInput, parent: Container): Container;
  update(input: TileVisualInput, displayObject: Container): void;
  unmount(displayObject: Container): void;
  dispose?(): void;
}

export interface BuildingVisual {
  readonly layer: 'building';
  /** Every building as a low block; the next update() of each one shows it. */
  low: boolean;
  /** Paints what mount() will show, for a building that can come into view. False if there is no room for more of them. */
  prepare(input: BuildingVisualInput): boolean;
  mount(input: BuildingVisualInput, parent: Container): Container;
  update(input: BuildingVisualInput, displayObject: Container): void;
  /** The whole building in shades of one colour, or as it is for null. Stays through update(). */
  setTint(displayObject: Container, tint: number | null): void;
  /** Give it a part of its height, 0..1, for a building that rises, and an opacity for one that is not seen yet or that one sees through. */
  setHeight(displayObject: Container, height: number, opacity: number): void;
  unmount(displayObject: Container): void;
  dispose?(): void;
  /** Middle of the building's highest roof (stacks, signs and masts excluded), in the coordinate
   * frame `mount()` uses. The overlay puts status badges here without duplicating geometry math. */
  getBadgePoint(building: Omit<BuildingVisualInput, 'street'>): { x: number; y: number };
  /** What `displayObject` covers as it is drawn now, relative to its position. */
  getSilhouette(displayObject: Container): Silhouette;
  /** The drawings `displayObject` shows now, without a data view, the lowest first, and the masses it is made of. */
  getDrawings(displayObject: Container): { drawings: readonly GraphicsContext[]; masses: readonly Mass[] };
}

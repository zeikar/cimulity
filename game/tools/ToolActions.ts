/**
 * Tool command builders
 *
 * Tools read world state to decide intent and return pure ToolCommand
 * objects; the engine dispatcher applies them. Tools never mutate core.
 */

import { Tool } from './Tool';
import { contains } from '../core/buildingFootprint';
import { TileType, createTile, isZoneType } from '../core/Tile';
import type { Tile } from '../core/Tile';
import { SEA_LEVEL, MAX_ELEVATION, tileVertices, tilesTouchingVertex } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import type { World } from '../core/World';
import type { ToolCommand } from './ToolCommand';
import type { StructureType } from '../core/StructureMap';
import { isStructureType, structureFootprintSize } from '../core/StructureMap';
import { requiredMilestone } from '../core/milestones';

/**
 * Terrain tools refuse to edit the vertices of these cells: roads, zones and placed
 * buildings. The tile type is enough for the last, because a structure tile always has its
 * StructureMap entry (save validation and the dispatcher see to it).
 */
export function isStructuredCell(world: World, tile: Tile, x: number, y: number): boolean {
  if (tile.type === TileType.ROAD || isZoneType(tile.type) || isStructureType(tile.type)) return true;
  return world.getMap().getBuildings().getBuildingAt(x, y) !== null;
}

function wouldBreakStructuredTile(
  world: World,
  vx: number,
  vy: number,
  newHeight: number
): boolean {
  const terrain = world.getTerrain();
  const map = world.getMap();
  for (const [tx, ty] of tilesTouchingVertex(vx, vy, terrain.getWidth(), terrain.getHeight())) {
    const tile = map.getTile(tx, ty);
    if (!tile || !isStructuredCell(world, tile, tx, ty)) continue;
    const heights = tileVertices(tx, ty).map(([cx, cy]) =>
      cx === vx && cy === vy ? newHeight : terrain.getVertexHeight(cx, cy)
    );
    const flat = heights.every((h) => h === heights[0]);
    if (!flat || heights[0] <= SEA_LEVEL) return true;
  }
  return false;
}

/** Narrow union of the three placeable zone tile types. */
type ZoneTileType = TileType.ZONE_RESIDENTIAL | TileType.ZONE_COMMERCIAL | TileType.ZONE_INDUSTRIAL;

/** Why a tile cannot take what the tool would put there. */
export type Refusal = 'locked' | 'off-map' | 'building' | 'zone' | 'road' | 'track' | 'water' | 'slope' | TrackRefusal;
/** Only trackWay (RailTool.ts) gives these: no way for a track, and not one tile, is refused. */
type TrackRefusal = 'branch' | 'no-way' | 'one-station';

type PlaceClassification = 'emit' | 'skip' | Refusal;

function isRefusal(c: PlaceClassification): c is Refusal {
  return c !== 'emit' && c !== 'skip';
}

function groundRefusal(world: World, x: number, y: number): Refusal {
  return world.isWater(x, y) ? 'water' : 'slope';
}

function classifyRoadTile(world: World, x: number, y: number): PlaceClassification {
  const map = world.getMap();
  const tile = map.getTile(x, y);
  if (!tile) return 'off-map';
  if (tile.type === TileType.ROAD) return 'skip';
  if (isZoneType(tile.type)) return map.getBuildings().getBuildingAt(x, y) ? 'building' : 'zone';
  if (isStructureType(tile.type)) return 'building';
  if (!world.canBuildRoadAt(x, y)) return groundRefusal(world, x, y);
  return 'emit';
}

function classifyZoneTile(
  world: World, x: number, y: number, zoneType: ZoneTileType
): PlaceClassification {
  const tile = world.getMap().getTile(x, y);
  if (!tile) return 'off-map';
  if (isStructureType(tile.type)) return 'building';
  // Before the road below it, because Bulldoze takes the track first.
  if (world.getRails().has(x, y)) return 'track';
  if (tile.type === TileType.ROAD) return 'road';
  if (tile.type === zoneType) return 'skip';
  if (!world.canBuildAt(x, y, 1, 1)) return groundRefusal(world, x, y);
  return 'emit';
}

const ZONE_TILE: Partial<Record<Tool, ZoneTileType>> = {
  [Tool.ZONE_RESIDENTIAL]: TileType.ZONE_RESIDENTIAL,
  [Tool.ZONE_COMMERCIAL]: TileType.ZONE_COMMERCIAL,
  [Tool.ZONE_INDUSTRIAL]: TileType.ZONE_INDUSTRIAL,
};

/** The one mapping from a tool to its placement rule. Bulldoze and terrain tools refuse no tile, and trackWay finds only tiles that are fine for Rail. */
function classifyTile(tool: Tool, world: World, x: number, y: number): PlaceClassification {
  if (tool === Tool.ROAD) return classifyRoadTile(world, x, y);
  const zoneType = ZONE_TILE[tool];
  if (zoneType) return classifyZoneTile(world, x, y, zoneType);
  if (isStructureType(tool)) return classifyStructurePlacement(world, x, y, tool);
  return 'emit';
}

/** The first refusal along the path, or null. */
export function firstRefusal(tool: Tool, tiles: readonly TileCoord[], world: World): Refusal | null {
  for (const { x, y } of tiles) {
    const c = classifyTile(tool, world, x, y);
    if (isRefusal(c)) return c;
  }
  return null;
}

export interface ToolPreview {
  /**
   * The caller-provided drag path tiles — copied verbatim from the `tiles`
   * argument. The builder does NOT filter for in-bounds; that is the caller's
   * responsibility. `planAction` in CommandDispatcher.ts performs in-bounds
   * filtering BEFORE invoking this builder.
   */
  readonly pathTiles: TileCoord[];
  /** Subset of pathTiles that the active tool refuses. */
  readonly rejected: TileCoord[];
  /** True iff the tool is transactional (ROAD, or RAIL, whose refusal planAction adds) AND `rejected.length > 0`. */
  readonly allOrNothingBlocked: boolean;
  /** Buildings the action would remove: under bulldoze, or under a zone of another type. The same
   *  tiles Map.setTileAndReconcile removes a building for, so not those that only lose yard. */
  readonly affectedBuildingIds: ReadonlySet<number>;
}

export function buildToolPreview(tool: Tool, tiles: TileCoord[], world: World): ToolPreview {
  const affectedBuildingIds: Set<number> = new Set<number>();

  if (tool === Tool.BULLDOZE) {
    const map = world.getMap();
    // Expanded pathTiles: raw drag cells, but power-plant cells are replaced by
    // their full structure footprint so the ghost covers all cells the bulldoze
    // will destroy. Dedup by key so overlapping drags don't double-list cells.
    const seenPathKeys = new Set<string>();
    const expandedPathTiles: TileCoord[] = [];
    const addPathTile = (coord: TileCoord): void => {
      const key = `${coord.x},${coord.y}`;
      if (seenPathKeys.has(key)) return;
      seenPathKeys.add(key);
      expandedPathTiles.push(coord);
    };
    for (const { x, y } of tiles) {
      const currentTile = map.getTile(x, y);
      if (!currentTile) continue;
      // Structure tiles: expand to the full footprint so the preview covers all cells the
      // bulldoze will destroy, not just the hovered cell.
      if (isStructureType(currentTile.type)) {
        const structure = world.getStructureMap().getStructureAt(x, y);
        if (structure !== null) {
          for (const cell of structure.footprint) addPathTile(cell);
        } else {
          addPathTile({ x, y });
        }
        continue;
      }
      addPathTile({ x, y });
      // Mirror Map.setTileAndReconcile's building-removal precondition:
      // only zone tiles trigger building removal, NOT road tiles.
      // affectedBuildingIds: zone buildings only; structures (power plants) are removed at dispatch time and do not surface here.
      if (!isZoneType(currentTile.type)) continue;
      const building = map.getBuildings().getBuildingAt(x, y);
      if (building !== null && contains(building.structureRect, { x, y })) {
        affectedBuildingIds.add(building.id);
      }
    }
    return { pathTiles: expandedPathTiles, rejected: [], allOrNothingBlocked: false, affectedBuildingIds };
  }

  // For a placed building other than a park `tiles` is its NW anchor alone; planAction draws the footprint.
  const rejected: TileCoord[] = [];
  for (const tile of tiles) {
    const c = classifyTile(tool, world, tile.x, tile.y);
    if (isRefusal(c)) rejected.push(tile);
    if (c !== 'emit' || !(tool in ZONE_TILE)) continue;
    const building = world.getMap().getBuildings().getBuildingAt(tile.x, tile.y);
    if (building !== null && contains(building.structureRect, tile)) affectedBuildingIds.add(building.id);
  }
  return { pathTiles: [...tiles], rejected, allOrNothingBlocked: tool === Tool.ROAD && rejected.length > 0, affectedBuildingIds };
}

/**
 * Build the commands a tool would apply on a set of tiles
 * @returns the intended tile writes (empty if the tool changes nothing)
 */
export function buildToolCommands(
  tool: Tool,
  tiles: TileCoord[],
  world: World,
  dragStart: TileCoord
): ToolCommand[] {
  const zoneType = ZONE_TILE[tool];
  if (zoneType) return buildZoneCommands(zoneType, tiles, world);
  if (isStructureType(tool)) return tiles.flatMap((anchor) => buildStructureCommands(tool, anchor, world));
  switch (tool) {
    case Tool.ROAD:
      return buildRoadCommands(tiles, world);
    case Tool.RAIL:
      return tiles.map(({ x, y }) => ({ kind: 'track', x, y, on: true }));
    case Tool.BULLDOZE:
      return buildBulldozeCommands(tiles, world);
    case Tool.TERRAIN_UP:
      return buildTerrainUpCommands(tiles, world);
    case Tool.TERRAIN_DOWN:
      return buildTerrainDownCommands(tiles, world);
    case Tool.TERRAIN_LEVEL:
      return buildTerrainLevelCommands(tiles, world, dragStart);
    default:
      // SELECT modifies nothing.
      return [];
  }
}

function buildRoadCommands(tiles: TileCoord[], world: World): ToolCommand[] {
  const commands: ToolCommand[] = [];
  let anyRejected = false;
  for (const { x, y } of tiles) {
    const c = classifyRoadTile(world, x, y);
    if (isRefusal(c)) { anyRejected = true; continue; }
    if (c === 'skip') continue;
    commands.push({ kind: 'tile', x, y, tile: createTile(x, y, TileType.ROAD) });
  }
  return anyRejected ? [] : commands;
}

/**
 * Build bulldoze commands.
 * Clears roads and zone tiles to a dirt scar that the simulation regrows to
 * grass on the next tick. Natural terrain (water, grass, dirt) is left
 * untouched. A bulldoze on any cell of a power plant or water tower emits one
 * `remove-structure` per structure in the batch — cost is charged once per
 * structure regardless of how many of its cells the bulldoze path overlaps.
 * On a tile with a track only the track goes; what is below it takes another bulldoze.
 */
function buildBulldozeCommands(tiles: TileCoord[], world: World): ToolCommand[] {
  const map = world.getMap();
  const commands: ToolCommand[] = [];
  const seenStructures = new Set<number>();

  for (const coord of tiles) {
    const { x, y } = coord;
    const currentTile = map.getTile(x, y);

    if (!currentTile) continue;

    if (world.getRails().has(x, y)) {
      commands.push({ kind: 'track', x, y, on: false });
      continue;
    }

    // Structure tile: emit one remove-structure per structure (dedup by id).
    if (isStructureType(currentTile.type)) {
      const s = world.getStructureMap().getStructureAt(x, y);
      // Defensive: by invariant s is never null when tile is a structure type.
      // If null, skip — the dispatcher's invariant check enforces correctness for production.
      if (s === null) continue;
      if (!seenStructures.has(s.id)) {
        commands.push({ kind: 'remove-structure', structureId: s.id });
        seenStructures.add(s.id);
      }
      continue;
    }

    const clearable = currentTile.type === TileType.ROAD || isZoneType(currentTile.type);
    if (!clearable) continue;

    commands.push({
      kind: 'tile',
      x,
      y,
      tile: createTile(x, y, TileType.DIRT),
    });
  }

  return commands;
}

/**
 * Shared NW-anchored footprint builder for any 2×2 (or other sized) structure type.
 * Reads the canonical footprint dimensions from `structureFootprintSize` so this
 * function and the serialization layer can never drift apart.
 */
export function structureFootprint(anchor: TileCoord, type: StructureType): TileCoord[] {
  const { w, h } = structureFootprintSize(type);
  const cells: TileCoord[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      cells.push({ x: anchor.x + dx, y: anchor.y + dy });
    }
  }
  return cells;
}

/**
 * Thin alias retained for existing imports/tests; prefer structureFootprint for new callers.
 */
export function powerPlantFootprint(anchor: TileCoord): TileCoord[] {
  return structureFootprint(anchor, 'power_plant');
}

/**
 * Shared placement validator for any service structure (power plant, water
 * tower, police station). Identical rules for every structure type — only the
 * footprint size and the unlocking milestone (via the type) differ — so all structure tools share one body
 * to prevent drift.
 */
function classifyStructurePlacement(
  world: World,
  x: number,
  y: number,
  type: StructureType,
): 'emit' | Refusal {
  if (requiredMilestone(type) > world.getMilestone()) return 'locked';
  const map = world.getMap();
  const { w, h } = structureFootprintSize(type);
  const cells = structureFootprint({ x, y }, type);
  if (cells.some((c) => !map.getTile(c.x, c.y))) return 'off-map';
  for (const { x: cx, y: cy } of cells) {
    if (map.getBuildings().getBuildingAt(cx, cy) !== null) return 'building';
    if (world.getStructureMap().getStructureAt(cx, cy) !== null) return 'building';
    if (world.getRails().has(cx, cy)) return 'track';
    const { type: ground } = map.getTile(cx, cy)!;
    if (ground === TileType.ROAD) return 'road';
    if (isZoneType(ground)) return 'zone';
    if (ground !== TileType.GRASS && ground !== TileType.DIRT) return 'building';
  }
  if (cells.some((c) => world.isWater(c.x, c.y))) return 'water';
  // isFlatArea, not canBuildAt: canBuildAt lets a 1x1 stand on a coplanar slope, which
  // mapSerialization rejects, and one such structure makes the whole save unloadable.
  if (!world.getTerrain().isFlatArea(x, y, w, h, (cx, cy) => world.isWater(cx, cy))) return 'slope';
  return 'emit';
}

function buildStructureCommands(type: StructureType, { x, y }: TileCoord, world: World): ToolCommand[] {
  if (classifyStructurePlacement(world, x, y, type) !== 'emit') return [];
  return [{ kind: 'place-structure', x, y, structureType: type }];
}

function buildZoneCommands(zoneType: ZoneTileType, tiles: TileCoord[], world: World): ToolCommand[] {
  const commands: ToolCommand[] = [];
  for (const { x, y } of tiles) {
    const c = classifyZoneTile(world, x, y, zoneType);
    if (c !== 'emit') continue;
    commands.push({ kind: 'tile', x, y, tile: createTile(x, y, zoneType) });
  }
  return commands;
}

function buildTerrainUpCommands(tiles: TileCoord[], world: World): ToolCommand[] {
  return buildTerrainVertexEditCommand(tiles, world, 'up');
}

function buildTerrainDownCommands(tiles: TileCoord[], world: World): ToolCommand[] {
  return buildTerrainVertexEditCommand(tiles, world, 'down');
}

function buildTerrainLevelCommands(
  tiles: TileCoord[],
  world: World,
  dragStart: TileCoord
): ToolCommand[] {
  const terrain = world.getTerrain();
  const map = world.getMap();

  if (!map.getTile(dragStart.x, dragStart.y)) return [];

  const c = terrain.getTileCornerHeights(dragStart.x, dragStart.y);
  const target = Math.min(c.topH, c.rightH, c.bottomH, c.leftH);

  const vertices = new Map<string, { vx: number; vy: number }>();
  for (const { x, y } of tiles) {
    const tile = map.getTile(x, y);
    if (!tile) continue;
    if (isStructuredCell(world, tile, x, y)) continue;
    for (const [vx, vy] of tileVertices(x, y)) {
      vertices.set(`${vx},${vy}`, { vx, vy });
    }
  }

  const writes = [...vertices.values()]
    .sort((a, b) => a.vy - b.vy || a.vx - b.vx)
    .flatMap(({ vx, vy }) => {
      const h = terrain.getVertexHeight(vx, vy);
      if (h === target) return [];

      // Search from target toward h so the closest-to-target legal value wins.
      const step = target < h ? 1 : -1;
      let h_new = h;
      for (let v = target; v !== h; v += step) {
        if (terrain.canPlayerSetVertexHeight(vx, vy, v)) {
          h_new = v;
          break;
        }
      }

      if (h_new === h) return [];
      if (wouldBreakStructuredTile(world, vx, vy, h_new)) return [];
      return [{ vx, vy, height: h_new }];
    });

  if (writes.length === 0) return [];
  return [{ kind: 'vertex-edit', direction: 'level', writes }];
}

function buildTerrainVertexEditCommand(
  tiles: TileCoord[],
  world: World,
  direction: 'up' | 'down'
): ToolCommand[] {
  const terrain = world.getTerrain();
  const map = world.getMap();
  const vertices = new Map<string, { vx: number; vy: number }>();

  for (const { x, y } of tiles) {
    const tile = map.getTile(x, y);
    if (!tile) continue;
    if (isStructuredCell(world, tile, x, y)) continue;
    for (const [vx, vy] of tileVertices(x, y)) {
      vertices.set(`${vx},${vy}`, { vx, vy });
    }
  }

  const writes = [...vertices.values()]
    .sort((a, b) => a.vy - b.vy || a.vx - b.vx)
    .flatMap(({ vx, vy }) => {
      const current = terrain.getVertexHeight(vx, vy);
      const height = direction === 'up' ? current + 1 : current - 1;
      if (height < SEA_LEVEL || height > MAX_ELEVATION) return [];
      if (!terrain.canPlayerSetVertexHeight(vx, vy, height)) return [];
      if (wouldBreakStructuredTile(world, vx, vy, height)) return [];
      return [{ vx, vy, height }];
    });

  if (writes.length === 0) return [];
  return [{ kind: 'vertex-edit', direction, writes }];
}

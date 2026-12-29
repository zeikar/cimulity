/**
 * Tool command builders
 *
 * Tools read world state to decide intent and return pure ToolCommand
 * objects; the engine dispatcher applies them. Tools never mutate core.
 */

import { Tool } from './Tool';
import { contains } from '../core/buildingFootprint';
import { TileType, createTile, isZoneType } from '../core/Tile';
import { SEA_LEVEL, MAX_ELEVATION, MIN_LAND_ELEVATION, tileVertices, tilesTouchingVertex } from '../core/Terrain';
import type { VertexWrite } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import type { TileLayer } from '../core/TileLayer';
import type { World } from '../core/World';
import type { ToolCommand } from './ToolCommand';
import type { HarbourType, StructureType } from '../core/StructureMap';
import { isHarbour, isLandmark, isStructureType, landmarksIn, structureFootprintSize } from '../core/StructureMap';
import { landmarkProgress, landmarkReady } from '../core/landmarks';
import { BUS_FROM, SUBWAY_FROM, requiredMilestone, worksThroughRoad } from '../core/milestones';
import { touchesRoad } from '../core/roadGraph';
import { canCarryStop } from '../core/buses';
import { harbourPlaces, harbourWay, quays, seaLanes } from '../core/harbour';
import { gradeBuilding, gradeRoad, gradeLand, isStructuredCell } from './grading';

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
    if (isQuay(world, tx, ty)) return true;
    if (!tile || !isStructuredCell(world, tile, tx, ty)) continue;
    // One corner more could lift a bridge out of the water.
    if (world.isBridge(tx, ty)) return true;
    const heights = tileVertices(tx, ty).map(([cx, cy]) =>
      cx === vx && cy === vy ? newHeight : terrain.getVertexHeight(cx, cy)
    );
    const flat = heights.every((h) => h === heights[0]);
    if (!flat || heights[0] <= SEA_LEVEL) return true;
  }
  return false;
}

/** The shore under the quay of a harbour. */
const isQuay = (world: World, x: number, y: number) => world.isWater(x, y) && quays(world).some((cell) => cell.x === x && cell.y === y);

/** Narrow union of the three placeable zone tile types. */
type ZoneTileType = TileType.ZONE_RESIDENTIAL | TileType.ZONE_COMMERCIAL | TileType.ZONE_INDUSTRIAL;

/** Why a tile cannot take what the tool would put there. 'same': a park stands on it already. */
export type Refusal = 'locked' | 'same' | 'off-map' | 'building' | 'zone' | 'road' | 'track' | 'water' | 'slope' | 'shore' | 'no-road' | 'stop' | TrackRefusal;
/** Only trackWay (RailTool.ts) gives these: no way for a track, and not one tile, is refused. */
type TrackRefusal = 'branch' | 'no-way' | 'one-station' | 'lone';

type PlaceClassification = 'emit' | 'skip' | Refusal;

function isRefusal(c: PlaceClassification): c is Refusal {
  return c !== 'emit' && c !== 'skip';
}

/** A road goes through zoned land where nothing stands and no garden or yard lies: a street drawn after its zones is no mistake. */
function classifyRoadTile(world: World, x: number, y: number): PlaceClassification {
  const map = world.getMap();
  const tile = map.getTile(x, y);
  if (!tile) return 'off-map';
  if (tile.type === TileType.ROAD) return 'skip';
  return map.getBuildings().getBuildingAt(x, y) || isStructureType(tile.type) || isQuay(world, x, y) ? 'building' : 'emit';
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
  return world.isWater(x, y) ? 'water' : 'emit';
}

/** For a bus stop or a subway entrance, `own`, on a road that has none of the `other` kind: the pavement has room for one. `from` is the tier that unlocks it. */
function classifyStop(world: World, x: number, y: number, own: TileLayer, other: TileLayer, from: number): PlaceClassification {
  if (world.getMilestone() < from) return 'locked';
  if (!canCarryStop(world.getMap(), (cx, cy) => world.isWater(cx, cy), x, y)) return 'no-road';
  if (other.has(x, y)) return 'stop';
  return own.has(x, y) ? 'skip' : 'emit';
}

const ZONE_TILE: Partial<Record<Tool, ZoneTileType>> = {
  [Tool.ZONE_RESIDENTIAL]: TileType.ZONE_RESIDENTIAL,
  [Tool.ZONE_COMMERCIAL]: TileType.ZONE_COMMERCIAL,
  [Tool.ZONE_INDUSTRIAL]: TileType.ZONE_INDUSTRIAL,
};

/** The one mapping from a tool to its placement rule. Bulldoze and terrain tools refuse no tile, and trackWay finds only tiles that are fine for Rail. `alone`: the action is about this tile only. */
function classifyTile(tool: Tool, world: World, x: number, y: number, alone: boolean): PlaceClassification {
  if (tool === Tool.ROAD) return classifyRoadTile(world, x, y);
  const zoneType = ZONE_TILE[tool];
  if (zoneType) return classifyZoneTile(world, x, y, zoneType);
  if (isStructureType(tool)) return classifyStructurePlacement(world, x, y, tool, alone);
  if (tool === Tool.BUS_STOP) return classifyStop(world, x, y, world.getBusStops(), world.getEntrances(), BUS_FROM);
  if (tool === Tool.SUBWAY) return classifyStop(world, x, y, world.getEntrances(), world.getBusStops(), SUBWAY_FROM);
  return 'emit';
}

/** What a tool finds on its tiles, and the ground it makes for them. */
export interface Layout {
  readonly refused: ReadonlyMap<TileCoord, Refusal>;
  readonly ground: readonly VertexWrite[];
}

export function layOut(tool: Tool, tiles: readonly TileCoord[], world: World): Layout {
  const refused = new Map<TileCoord, Refusal>();
  const open: TileCoord[] = [];
  for (const tile of tiles) {
    const c = classifyTile(tool, world, tile.x, tile.y, tiles.length === 1);
    if (isRefusal(c)) refused.set(tile, c);
    // Land zoned already stays as it is for another zone, also where an old save has it on a slope.
    else if (c === 'emit' && !(tool in ZONE_TILE && isZoneType(world.getMap().getTile(tile.x, tile.y)!.type))) open.push(tile);
  }
  if (open.length === 0 || (tool === Tool.ROAD && refused.size > 0)) return { refused, ground: [] };
  // Tools that neither pave, zone nor build shape no ground of their own here.
  if (tool !== Tool.ROAD && !(tool in ZONE_TILE) && !isStructureType(tool)) return { refused, ground: [] };
  if (tiles.length > 1 && tool !== Tool.ROAD) {
    // Land of another use ends a lot, unless this drag gives it the new one. A park may lie behind any.
    const zone = ZONE_TILE[tool], dragged = new Set(tiles.filter((tile) => !refused.has(tile)).map(({ x, y }) => `${x},${y}`));
    const { writes, misfits } = gradeLand(world, open, ({ type, x, y }) => !zone || type === zone || dragged.has(`${x},${y}`), zone !== undefined);
    for (const tile of misfits) refused.set(tile, 'slope');
    return { refused, ground: writes };
  }
  // A whole that fits or does not: a street, or one building, zone tile or park.
  const { writes, misfits: [misfit] } = tool === Tool.ROAD ? gradeRoad(world, tiles) : gradeBuilding(world, isStructureType(tool) ? structureFootprint(open[0], tool) : open, isHarbour(tool) ? MIN_LAND_ELEVATION : undefined);
  if (misfit) refused.set(tool === Tool.ROAD ? misfit : open[0], 'slope');
  return { refused, ground: writes };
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
  /** Why, by tile of the path. */
  readonly refused: ReadonlyMap<TileCoord, Refusal>;
  /** True iff the tool is transactional (ROAD, or RAIL, whose refusal planAction adds) AND `rejected.length > 0`. */
  readonly allOrNothingBlocked: boolean;
  /** Buildings the action would remove: under bulldoze, or under a zone of another type. The same
   *  tiles Map.setTileAndReconcile removes a building for, so not those that only lose yard. */
  readonly affectedBuildingIds: ReadonlySet<number>;
}

export function buildToolPreview(tool: Tool, tiles: TileCoord[], world: World, layout: Layout = layOut(tool, tiles, world)): ToolPreview {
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
    return { pathTiles: expandedPathTiles, rejected: [], refused: new Map(), allOrNothingBlocked: false, affectedBuildingIds };
  }

  // For a placed building other than a park `tiles` is its NW anchor alone; planAction draws the footprint.
  const { refused } = layout;
  const rejected = tiles.filter((tile) => refused.has(tile));
  for (const tile of tiles) {
    if (!(tool in ZONE_TILE) || refused.has(tile) || classifyTile(tool, world, tile.x, tile.y, tiles.length === 1) !== 'emit') continue;
    const building = world.getMap().getBuildings().getBuildingAt(tile.x, tile.y);
    if (building !== null && contains(building.structureRect, tile)) affectedBuildingIds.add(building.id);
  }
  return { pathTiles: [...tiles], rejected, refused, allOrNothingBlocked: tool === Tool.ROAD && rejected.length > 0, affectedBuildingIds };
}

/**
 * Build the commands a tool would apply on a set of tiles
 * @returns the intended tile writes (empty if the tool changes nothing)
 */
export function buildToolCommands(
  tool: Tool,
  tiles: TileCoord[],
  world: World,
  dragStart: TileCoord,
  layout: Layout = layOut(tool, tiles, world),
): ToolCommand[] {
  if (tool === Tool.ROAD || tool in ZONE_TILE || isStructureType(tool)) return buildConstructionCommands(tool, tiles, world, layout);
  switch (tool) {
    case Tool.RAIL:
      return tiles.map(({ x, y }) => ({ kind: 'track', x, y, on: true }));
    case Tool.BUS_STOP:
    case Tool.SUBWAY: {
      const kind = tool === Tool.SUBWAY ? 'entrance' : 'bus-stop';
      return tiles.filter(({ x, y }) => classifyTile(tool, world, x, y, true) === 'emit').map(({ x, y }) => ({ kind, x, y, on: true }));
    }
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

/** Ground first, then what stands on it, in one batch: applyCommands does all of it or nothing. */
function buildConstructionCommands(tool: Tool, tiles: readonly TileCoord[], world: World, { refused, ground }: Layout): ToolCommand[] {
  if (tool === Tool.ROAD && refused.size > 0) return [];
  const type = tool === Tool.ROAD ? TileType.ROAD : ZONE_TILE[tool];
  const builds = tiles
    .filter((tile) => !refused.has(tile) && classifyTile(tool, world, tile.x, tile.y, tiles.length === 1) === 'emit')
    .map(({ x, y }): ToolCommand => {
      if (type) return { kind: 'tile', x, y, tile: createTile(x, y, type) };
      const way = (isHarbour(tool) && harbourWay(world, { x, y }, seaLanes(world))) || undefined;
      return { kind: 'place-structure', x, y, structureType: tool as StructureType, ...(way && { way }) };
    });
  return ground.length === 0 ? builds : [{ kind: 'vertex-edit', direction: 'level', writes: ground }, ...builds];
}

/**
 * Build bulldoze commands.
 * Clears roads and zone tiles to a dirt scar that the simulation regrows to
 * grass on the next tick, and bridges to the water below them, which is grass. Natural terrain (water, grass, dirt) is left
 * untouched. A bulldoze on any cell of a power plant or water tower emits one
 * `remove-structure` per structure in the batch — cost is charged once per
 * structure regardless of how many of its cells the bulldoze path overlaps.
 * Each bulldoze takes one thing from a tile, from the top: a track, then a bus stop or subway entrance, then what is below.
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
    if (world.getBusStops().has(x, y)) {
      commands.push({ kind: 'bus-stop', x, y, on: false });
      continue;
    }
    if (world.getEntrances().has(x, y)) {
      commands.push({ kind: 'entrance', x, y, on: false });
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
      tile: createTile(x, y, world.isWater(x, y) ? TileType.GRASS : TileType.DIRT),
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
 * footprint size, the unlocking milestone (via the type) and what a city must have earned for a landmark
 * differ — so all structure tools share one body to prevent drift. Only a park, and only one placed `alone`, takes zoned
 * land that no building stands on: a drag over a block must not eat its gardens by accident. `lanes` spares a caller with
 * many places for a harbour to work out the way of the ships for each.
 */
function classifyStructurePlacement(
  world: World,
  x: number,
  y: number,
  type: StructureType,
  alone: boolean,
  lanes?: Int32Array,
): 'emit' | Refusal {
  if (requiredMilestone(type) > world.getMilestone()) return 'locked';
  const map = world.getMap();
  const structures = world.getStructureMap();
  // Before any look at the ground, or its price would be named for what cannot be built.
  if (isLandmark(type) && (landmarksIn(structures.iterStructures()).includes(type) || !landmarkReady(type, landmarkProgress(map, structures)))) return 'locked';
  const cells = structureFootprint({ x, y }, type);
  // Before anything that stands in the way: nobody is to clear land where no harbour can be.
  if (isHarbour(type) && (cells.some((c) => world.isWater(c.x, c.y)) || !harbourWay(world, { x, y }, lanes ?? seaLanes(world)))) return 'shore';
  if (cells.some((c) => !map.getTile(c.x, c.y))) return 'off-map';
  const takesZones = alone && type === 'park';
  for (const { x: cx, y: cy } of cells) {
    const building = map.getBuildings().getBuildingAt(cx, cy);
    if (building !== null && !(takesZones && !contains(building.structureRect, { x: cx, y: cy }))) return 'building';
    const standing = structures.getStructureAt(cx, cy);
    if (standing !== null) return type === 'park' && standing.type === 'park' ? 'same' : 'building';
    if (world.getRails().has(cx, cy)) return 'track';
    const { type: ground } = map.getTile(cx, cy)!;
    if (ground === TileType.ROAD) return 'road';
    if (isZoneType(ground)) {
      if (!takesZones) return 'zone';
    } else if (ground !== TileType.GRASS && ground !== TileType.DIRT) return 'building';
  }
  if (cells.some((c) => world.isWater(c.x, c.y))) return 'water';
  return 'emit';
}

/** Whether this building can stand with its corner there, whatever it costs. A park may take a garden. */
export const canStand = (world: World, type: StructureType, { x, y }: TileCoord, lanes?: Int32Array): boolean =>
  classifyStructurePlacement(world, x, y, type, true, lanes) === 'emit' && gradeBuilding(world, structureFootprint({ x, y }, type), isHarbour(type) ? MIN_LAND_ELEVATION : undefined).misfits.size === 0;

/** Whether a coal plant or a service, which take 2 by 2 tiles each, has a place beside any road without bulldozing. Only tiles, ground and tracks decide it. */
export function hasSite(world: World): boolean {
  for (const tile of world.getMap().iterateTiles()) if (touchesRoad(world.getMap(), structureFootprint(tile, 'power_plant')) && canStand(world, 'power_plant', tile)) return true;
  return false;
}

/**
 * The anchor that a pointer means for a building of several tiles: its own tile. Where that is refused, or leaves a building that works
 * through a road without one, the nearest that covers this tile and does touch a road, or nobody could build it from the tile beside the
 * street on two of its four sides. Every place covers the tile, so a double click builds one only. If one
 * stands there already it is that one, or the preview would jump off what was just built.
 */
export function siteNear(world: World, type: StructureType, tile: TileCoord): TileCoord {
  const standing = world.getStructureMap().getStructureAt(tile.x, tile.y);
  if (standing?.type === type) return standing.anchor;
  const joins = (at: TileCoord) => touchesRoad(world.getMap(), structureFootprint(at, type));
  if (canStand(world, type, tile) && (!worksThroughRoad(type) || joins(tile))) return tile;
  return structureFootprint({ x: 0, y: 0 }, type)
    .sort((a, b) => a.x + a.y - b.x - b.y)
    .map(({ x, y }) => ({ x: tile.x - x, y: tile.y - y }))
    .find((at) => joins(at) && canStand(world, type, at)) ?? tile;
}

/** The anchors of all places where a harbour can be built now. */
export function harbourSites(world: World, type: HarbourType): TileCoord[] {
  const lanes = seaLanes(world);
  return harbourPlaces(world, lanes).filter((place) => canStand(world, type, place, lanes));
}

/**
 * The anchor that a pointer means: a harbour has no choice but to stand right at the shore, which few would hit to the tile. If one stands
 * there already it is that one, or a double click would build two. Where all places near are taken, the nearest says what is in the way.
 */
export function harbourSiteNear(world: World, type: HarbourType, { x, y }: TileCoord): TileCoord | null {
  const { w } = structureFootprintSize(type), middle = (w - 1) / 2;
  const away = (site: TileCoord) => Math.hypot(site.x + middle - x, site.y + middle - y);
  const near = (sites: TileCoord[]) => sites.filter((site) => Math.max(Math.abs(site.x + middle - x), Math.abs(site.y + middle - y)) <= w).sort((a, b) => away(a) - away(b));
  const lanes = seaLanes(world);
  const places = near(harbourPlaces(world, lanes));
  const free = places.find((place) => canStand(world, type, place, lanes));
  const [standing] = near([...world.getStructureMap().iterStructures()].filter((structure) => isHarbour(structure.type)).map(({ anchor }) => anchor));
  if (standing && (!free || away(standing) <= away(free))) return standing;
  return free ?? places[0] ?? null;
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

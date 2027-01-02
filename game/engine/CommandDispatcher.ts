/**
 * Command dispatcher: the seam between input intent and core mutation
 *
 * Given the current tool and a click or raw drag, resolves the tool's
 * path, bounds-filters it, asks the tool to build commands, then applies
 * those commands to core. Resolving the path with the current tool at
 * call time avoids stale-rule bugs. Tools never mutate core; the engine
 * applies their commands here.
 */

import { Tool } from '../tools/Tool';
import { snapRoadDragPath } from '../tools/RoadTool';
import { rectDragPath } from '../tools/BulldozeTool';
import { trackWay } from '../tools/RailTool';
import { buildToolCommands, buildToolPreview, harbourSiteNear, isStructuredCell, layOut, siteNear, structureFootprint } from '../tools';
import { BRIDGE_COST, BRIDGE_UPKEEP, BUS_STOP_COST, ROAD_COST, ROAD_UPKEEP, RAIL_COST, SUBWAY_COST, TUNNEL_COST, ZONE_COST, BULLDOZE_COST, SETTLEMENT_RESERVE, leastToStart, structureCost, structureUpkeep, terrainPrice } from '../core/World';
import { centralStationCount, centralStations } from '../core/downtown';
import { NO_CHANGERS, busForecast, canCarryStop, splitBus } from '../core/buses';
import type { BusForecast } from '../core/buses';
import { railSide } from '../core/changes';
import type { Riders } from '../core/riders';
import { nearestEntrance, splitSubway, subwayAt, withEntrance } from '../core/subway';
import { railLines, ridersIfJoined, splitRiders } from '../core/railway';
import { reachOfStructure, stationLand } from '../core/reach';
import { worksThroughRoad } from '../core/milestones';
import { plantHarmRadius, plantOutput } from '../core/powerPlants';
import { blackout } from '../core/blackout';
import { touchesRoad } from '../core/roadGraph';
import type { BuildingType } from '../core/Building';
import { contains, lotBboxOf, lotInFrontOf } from '../core/buildingFootprint';
import { isLandmark, isPowerPlant, isStructureType, landmarksIn } from '../core/StructureMap';
import { workingHarbours } from '../core/harbour';
import { visitorSpending } from '../core/visitors';
import type { Structure, StructureType } from '../core/StructureMap';
import { structureTileType } from '../core/mapSerialization';
import { TileType, createTile, isZoneType } from '../core/Tile';
import { TileLayer } from '../core/TileLayer';
import { SEA_LEVEL, tileVertices, tilesTouching, tilesTouchingVertex } from '../core/Terrain';
import type { VertexWrite } from '../core/Terrain';
import type { World } from '../core/World';
import { LOT_MAX_DEPTH, classifyEmptyZoneSpawnBlock, plannedLand, type GrowthLand } from '../core/zoneGrowth';
import type { TileCoord } from '../types/coordinates';
import type { Refusal, ToolCommand, ToolResult, ToolPreview } from '../tools';

/**
 * Single place tool→path mapping lives. Each drag tool owns its own path
 * rule: ROAD snaps to H/V/45° lines, BULLDOZE, PARK, all zone and all terrain tools
 * share the filled-rectangle rule (rectDragPath). RAIL reads the world to find its way, and has no path where there is none.
 */
function pathForTool(
  tool: Tool,
  start: TileCoord,
  end: TileCoord,
  world: World
): TileCoord[] {
  switch (tool) {
    case Tool.ROAD:
      return snapRoadDragPath(start, end);
    case Tool.RAIL: {
      const way = trackWay(world, start, end);
      return 'tiles' in way ? way.tiles : [];
    }
    case Tool.ZONE_RESIDENTIAL:
    case Tool.ZONE_COMMERCIAL:
    case Tool.ZONE_INDUSTRIAL:
    case Tool.BULLDOZE:
    case Tool.TERRAIN_UP:
    case Tool.TERRAIN_DOWN:
    case Tool.TERRAIN_LEVEL:
    case Tool.PARK:
      return rectDragPath(start, end);
    case Tool.POWER_PLANT:
    case Tool.SOLAR_FARM:
    case Tool.NUCLEAR_PLANT:
    case Tool.FUSION_PLANT:
    case Tool.POLICE_STATION:
    case Tool.FIRE_STATION:
    case Tool.HOSPITAL:
    case Tool.SCHOOL:
    case Tool.CENTRAL_STATION:
      return [siteNear(world, tool, start)];
    case Tool.WIND_TURBINE:
    case Tool.WATER_TOWER:
    case Tool.AIRPORT:
    case Tool.BOTANICAL_GARDEN:
    case Tool.SKY_TOWER:
    case Tool.BUS_STOP:
    case Tool.SUBWAY:
      // Drag collapses to a single click at the NW anchor.
      return [start];
    case Tool.HARBOUR:
    case Tool.FERRY_TERMINAL:
      return [harbourSiteNear(world, tool, start) ?? start];
    default:
      return [];
  }
}

const isZoned = (world: World, { x, y }: TileCoord): boolean => isZoneType(world.getMap().getTile(x, y)!.type);

const clearingCost = (tile: TileCoord, world: World): number => (isZoned(world, tile) ? BULLDOZE_COST : 0);

/** For a zone on a slope: walls cost what shaping the tile would. */
const wallCost = (cmd: ToolCommand, world: World): number => (cmd.kind === 'tile' && cmd.walls ? terrainPrice(world.getMilestone(), world.getPopulation()) : 0);

/**
 * Cost for a single command, keyed on the tile type being written.
 * Only bulldoze writes DIRT, and GRASS where it takes away a bridge, so BULLDOZE_COST is charged
 * for any bulldoze command regardless of the source tile type. Zone types share ZONE_COST when being placed.
 * A vertex edit pays for every tile it reshapes, neighbours outside the drag included: with free
 * neighbours, clicking every second tile would cost a quarter.
 *
 * Cost is per-command. A power-plant placement pays POWER_PLANT_COST once. The price of a central
 * station or landmark counts those standing before the batch, and no batch places two: only parks
 * are placed by dragging. The same goes for a subway entrance and its tunnel to the nearest one. A park or road on zoned land pays for the clearing too, as with Bulldoze before it.
 * A remove-structure pays BULLDOZE_COST once per plant — drag-rect dedup
 * happens at the tool layer, so one plant cannot be billed twice.
 */
function commandCost(cmd: ToolCommand, world: World): number {
  if (cmd.kind === 'vertex-edit') return tilesTouching(cmd.writes, world.getTerrain().getWidth(), world.getTerrain().getHeight()).length * terrainPrice(world.getMilestone(), world.getPopulation());
  if (cmd.kind === 'place-structure') {
    const standing = world.getStructureMap().getAllStructures();
    return structureCost(cmd.structureType, centralStationCount(standing), landmarksIn(standing).length) + clearingCost(cmd, world);
  }
  if (cmd.kind === 'remove-structure') return BULLDOZE_COST;
  if (cmd.kind === 'track') return cmd.on ? RAIL_COST : BULLDOZE_COST;
  if (cmd.kind === 'bus-stop') return cmd.on ? BUS_STOP_COST : BULLDOZE_COST;
  if (cmd.kind === 'entrance') {
    if (!cmd.on) return BULLDOZE_COST;
    const entrances = world.getEntrances(), { width } = entrances;
    return SUBWAY_COST + TUNNEL_COST * (nearestEntrance(entrances.cells(), cmd.y * width + cmd.x, width)?.tiles ?? 0);
  }
  const t = cmd.tile.type;
  if (t === TileType.ROAD) return (world.isWater(cmd.x, cmd.y) ? BRIDGE_COST : ROAD_COST) + clearingCost(cmd, world);
  if (isZoneType(t)) return ZONE_COST + wallCost(cmd, world);
  return BULLDOZE_COST;
}

/** Parks and stations raise land value themselves, the Botanical Garden through every park; some plants and an airport lower it. */
function changesLandValue(type: StructureType): boolean {
  return type === 'park' || type === 'central_station' || type === 'botanical_garden' || type === 'airport' || plantHarmRadius(type) > 0;
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * True when a command only tears something down: a structure, track, bus stop or subway entrance removal, or the
 * DIRT or, over water, GRASS tile write that buildBulldozeCommands (game/tools/ToolActions.ts)
 * emits for a ROAD/ZONE clear — the only tool that ever writes these. Drives the
 * zero-treasury escape hatch in applyCommands below.
 */
function isRemovalCommand(cmd: ToolCommand): boolean {
  if (cmd.kind === 'remove-structure') return true;
  if (cmd.kind === 'track' || cmd.kind === 'bus-stop' || cmd.kind === 'entrance') return !cmd.on;
  if (cmd.kind === 'tile') return cmd.tile.type === TileType.DIRT || cmd.tile.type === TileType.GRASS;
  return false;
}

/** Why the treasury does not allow a batch that costs `cost`, or null. */
function whyNotPaid(commands: readonly ToolCommand[], cost: number, world: World): 'money' | 'reserve' | null {
  if (commands.every(isRemovalCommand)) return null;
  const left = world.getMoney() - cost;
  if (left < 0) return 'money';
  // Ground under a road, zone or building belongs to it. Only digging for its own sake can empty the treasury for nothing.
  const keeps = world.getMilestone() === 0 && commands.every((c) => c.kind === 'vertex-edit');
  return keeps && left < SETTLEMENT_RESERVE ? 'reserve' : null;
}

/**
 * Apply tool commands to core state; report tiles actually written.
 * This is the only place tool-driven mutation reaches core.
 *
 * Cost is charged on the whole batch before any tile write (all-or-nothing).
 * Same-zone repaint emits no commands → zero total → free, no trySpend call.
 * Insufficient funds, or terrain work alone into a Settlement's reserve → silent no-op, empty changedTiles.
 *
 * Exception: a batch made entirely of removal commands (remove-structure, a track, bus stop or subway entrance taken away, or
 * the DIRT tile writes bulldoze emits) is never rejected for cost — it charges
 * whatever the treasury can cover, down to zero, and always applies. Demolition
 * is the player's only way to cut monthly upkeep (see the settlement in
 * `World.tick`), so it must stay available even at a zero treasury; blocking it
 * on cost would make a stuck budget unrecoverable.
 *
 * Power and water are recomputed at the end of `applyCommands` whenever any
 * command dirtied them, so the next render frame always reads a fresh snapshot
 * — even when the simulation is paused. `World.tick` recounts only what is
 * marked, so an edit that is not marked is never seen. Structure edits (place
 * or remove, any type) dirty BOTH maps because `propagateThroughRoadNetwork`
 * excludes every structure footprint from the reachable sweep regardless of
 * utility type — placing or removing any structure changes the
 * ownership-exclusion set, which can affect both derived maps. Road changes
 * also dirty both. Source selection (which structures seed which utility) remains independent inside PowerMap/WaterMap.
 *
 * Service coverage is likewise dirtied + drained post-apply on road edits OR
 * structure edits (place/remove, any type): coverage propagates along the road
 * network and structure footprints are excluded from that sweep, so either edit
 * can change the coverage surface.
 *
 * Fire coverage is dirtied + drained post-apply on road OR structure edits,
 * same as service: a fire station is a coverage source and any structure
 * footprint is excluded from the coverage sweep.
 *
 * Hospital coverage is dirtied + drained post-apply on road OR structure edits,
 * same as service/fire: a hospital is a coverage source and any structure
 * footprint is excluded from the coverage sweep.
 *
 * School coverage is dirtied + drained post-apply on road OR structure edits,
 * same as service/fire/hospital: a school is a coverage source and any structure
 * footprint is excluded from the coverage sweep.
 *
 * Exported so invariant-throw branches can be exercised directly in tests
 * without routing through the tool-command builders that normally prevent
 * those states from occurring.
 */
export function applyCommands(commands: ToolCommand[], world: World): ToolResult {
  if (commands.length === 0) return { changedTiles: [], affectedTiles: [], removedBuildingIds: [], cutBuildingIds: [] };

  const total = commands.reduce((s, c) => s + commandCost(c, world), 0);
  if (whyNotPaid(commands, total, world) !== null) return { changedTiles: [], affectedTiles: [], removedBuildingIds: [], cutBuildingIds: [] };
  // The builders give only legal ground. Checked before anything is paid, because a road on ground that did not move would not load again.
  if (commands.some((c) => c.kind === 'vertex-edit' && !world.getTerrain().canPlayerSetVertexHeights(c.writes))) {
    throw new Error('invariant: a vertex-edit command makes an illegal step between two corners');
  }
  // Less than the total only for a removal-only batch (see the JSDoc above). Never call trySpend(0).
  const charge = Math.min(total, world.getMoney());
  if (charge > 0) world.trySpend(charge);

  const map = world.getMap();
  const changedTiles: TileCoord[] = [];
  const affectedTiles: TileCoord[] = [];
  const removedBuildingIds: number[] = [];
  const cutBuildingIds: number[] = [];
  let landValueInvalidated = false;
  let powerInvalidated = false;
  let waterInvalidated = false;
  let serviceInvalidated = false;
  let fireInvalidated = false;
  let hospitalInvalidated = false;
  let schoolInvalidated = false;
  let trafficInvalidated = false;
  const pushedChanged = new Set<string>();
  const pushChanged = (x: number, y: number): void => {
    const key = tileKey(x, y);
    if (pushedChanged.has(key)) return;
    pushedChanged.add(key);
    changedTiles.push({ x, y });
  };

  for (const cmd of commands) {
    if (cmd.kind === 'vertex-edit') {
      const terrain = world.getTerrain();
      const convertedDirt = new Set<string>();
      const before = cmd.writes.map(({ vx, vy }) => terrain.getVertexHeight(vx, vy));
      terrain.setPlayerVertexHeights(cmd.writes);
      landValueInvalidated = true; // It may make a shore, or take one away.
      for (const [i, write] of cmd.writes.entries()) {
        const prevHeight = before[i];
        for (const [tx, ty] of tilesTouchingVertex(write.vx, write.vy, terrain.getWidth(), terrain.getHeight())) {
          pushChanged(tx, ty);

          if (cmd.direction === 'up') continue;
          // Only reconcile DIRT→GRASS when this specific write crossed sea level downward.
          // A 'level' write that raises a vertex, or a down-write on an already-below-sea-level
          // corner, must not trigger conversion.
          if (!(prevHeight > SEA_LEVEL && write.height <= SEA_LEVEL)) continue;
          if (terrain.getTileMinCornerHeight(tx, ty) > SEA_LEVEL) continue;
          const key = tileKey(tx, ty);
          if (convertedDirt.has(key)) continue;
          const tile = map.getTile(tx, ty);
          if (tile?.type !== TileType.DIRT) continue;
          const rec = map.setTileAndReconcile(tx, ty, createTile(tx, ty, TileType.GRASS));
          if (rec.changed) {
            convertedDirt.add(key);
            pushChanged(tx, ty);
          }
        }
      }
    } else if (cmd.kind === 'place-structure') {
      const footprint = structureFootprint({ x: cmd.x, y: cmd.y }, cmd.structureType);
      // Invariant: classifier passed, so addStructure must succeed.
      const structure = world.getStructureMap().addStructure({
        type: cmd.structureType,
        footprint,
        anchor: { x: cmd.x, y: cmd.y },
        ...(cmd.way && { way: cmd.way }),
      });
      // This branch should never fire: addStructure returned null despite classifier passing.
      // This can only happen if two place-structure commands overlap (the tool layer never produces that).
      if (structure === null) {
        throw new Error('invariant: addStructure returned null after classifier passed');
      }
      const tileType = structureTileType(cmd.structureType);
      for (const { x: cx, y: cy } of footprint) {
        const rec = map.setTileAndReconcile(cx, cy, createTile(cx, cy, tileType));
        pushChanged(cx, cy);
        // Defensively handle any removed building (classifier should have prevented this).
        if (rec.removedBuilding !== null) {
          removedBuildingIds.push(rec.removedBuilding.id);
          for (const coord of rec.removedBuilding.footprint) {
            affectedTiles.push(coord);
          }
        }
        // A park took its garden.
        if (rec.cutBuilding !== null) cutBuildingIds.push(rec.cutBuilding.id);
      }
      // Any structure placement invalidates both maps — the shared ownership-exclusion
      // set in propagateThroughRoadNetwork covers all structure footprints, so even a
      // water tower changes which cells the power sweep may enter (and vice-versa).
      // Service coverage is invalidated too: a police station is a coverage source, and
      // any structure footprint is excluded from the coverage sweep.
      // Fire coverage is invalidated too: a fire station is a coverage source, and
      // any structure footprint is excluded from the fire sweep.
      // Hospital coverage is invalidated too: a hospital is a coverage source, and
      // any structure footprint is excluded from the hospital sweep.
      // School coverage is invalidated too: a school is a coverage source, and
      // any structure footprint is excluded from the school sweep.
      // Land value: some structures change it by themselves (fast-path
      // below), AND any structure/road edit affects land value via the service-coverage
      // term — but we do NOT set landValueInvalidated for the other structures because the
      // markServiceDirty()/markFireDirty()/markHospitalDirty()/markSchoolDirty() calls
      // below cascade into landValueDirty (World.ts).
      if (changesLandValue(cmd.structureType)) landValueInvalidated = true;
      powerInvalidated = true;
      waterInvalidated = true;
      serviceInvalidated = true;
      fireInvalidated = true;
      hospitalInvalidated = true;
      schoolInvalidated = true;
      trafficInvalidated = true;
    } else if (cmd.kind === 'remove-structure') {
      const s = world.getStructureMap().getStructure(cmd.structureId);
      // Invariant: tool layer dedupes by id; a stale id cannot reach applyCommands through normal flow.
      if (s === null) {
        throw new Error('invariant: remove-structure references a missing structureId');
      }
      // Use the structure's stored footprint directly (authoritative; avoids any
      // drift from recomputing it).
      for (const { x: cx, y: cy } of s.footprint) {
        map.setTileAndReconcile(cx, cy, createTile(cx, cy, TileType.DIRT));
        pushChanged(cx, cy);
      }
      world.getStructureMap().removeStructure(s.id);
      // Any structure removal invalidates both maps — same ownership-exclusion reason
      // as placement above. Service coverage too (removing a police station drops its
      // coverage; removing any structure changes the sweep's exclusion set).
      // Fire coverage too (removing a fire station drops its coverage; removing any
      // structure changes the sweep's exclusion set).
      // Hospital coverage too (removing a hospital drops its coverage; removing any
      // structure changes the sweep's exclusion set).
      // School coverage too (removing a school drops its coverage; removing any
      // structure changes the sweep's exclusion set).
      // Land value: some structures change it by themselves (fast-path
      // below), AND any structure/road edit affects land value via the service-coverage
      // term — but we do NOT set landValueInvalidated for the other structures because the
      // markServiceDirty()/markFireDirty()/markHospitalDirty()/markSchoolDirty() calls
      // below cascade into landValueDirty (World.ts).
      if (changesLandValue(s.type)) landValueInvalidated = true;
      powerInvalidated = true;
      waterInvalidated = true;
      serviceInvalidated = true;
      fireInvalidated = true;
      hospitalInvalidated = true;
      schoolInvalidated = true;
      trafficInvalidated = true;
    } else if (cmd.kind === 'track') {
      world.getRails().set(cmd.x, cmd.y, cmd.on);
      pushChanged(cmd.x, cmd.y);
      trafficInvalidated = true;
    } else if (cmd.kind === 'bus-stop' || cmd.kind === 'entrance') {
      (cmd.kind === 'entrance' ? world.getEntrances() : world.getBusStops()).set(cmd.x, cmd.y, cmd.on);
      pushChanged(cmd.x, cmd.y);
      trafficInvalidated = true;
    } else {
      const prevTile = map.getTile(cmd.x, cmd.y);
      const rec = map.setTileAndReconcile(cmd.x, cmd.y, cmd.tile);
      if (rec.changed) {
        pushChanged(cmd.x, cmd.y);
        // Mark land value dirty when a ROAD or ZONE tile is placed or replaced.
        if (
          !landValueInvalidated &&
          (cmd.tile.type === TileType.ROAD ||
            isZoneType(cmd.tile.type) ||
            (prevTile !== null && (prevTile.type === TileType.ROAD || isZoneType(prevTile.type))))
        ) {
          landValueInvalidated = true;
        }
        // Mark power, water, and service coverage dirty when a ROAD tile is placed or a ROAD
        // tile is replaced. ROAD changes affect both utility graphs — a new road may extend
        // either network — and the coverage surface, which propagates along the road network.
        if (
          cmd.tile.type === TileType.ROAD ||
          (prevTile !== null && prevTile.type === TileType.ROAD)
        ) {
          powerInvalidated = true;
          waterInvalidated = true;
          serviceInvalidated = true;
          fireInvalidated = true;
          hospitalInvalidated = true;
          schoolInvalidated = true;
          trafficInvalidated = true;
        }
      }
      if (rec.removedBuilding !== null) {
        removedBuildingIds.push(rec.removedBuilding.id);
        for (const coord of rec.removedBuilding.footprint) {
          affectedTiles.push(coord);
        }
      }
      if (rec.cutBuilding !== null) cutBuildingIds.push(rec.cutBuilding.id);
    }
  }
  // Bulldoze takes a stop or an entrance before its road, but neither must outlive the road whatever the batch.
  const isWater = (x: number, y: number) => world.isWater(x, y);
  for (const layer of [world.getBusStops(), world.getEntrances()]) {
    for (const { x, y } of changedTiles) {
      if (!layer.has(x, y) || canCarryStop(map, isWater, x, y)) continue;
      layer.set(x, y, false);
      trafficInvalidated = true;
    }
  }
  if (landValueInvalidated) {
    world.markLandValueDirty();
  }
  if (removedBuildingIds.length + cutBuildingIds.length > 0) {
    // A removed building, or one whose lot touches fewer roads, changed the OD set; fold into the
    // single trafficInvalidated path below.
    // markLaborDirty() in that block cascades to markDemandDirty() — no explicit call needed here.
    trafficInvalidated = true;
  }
  // Post-apply recompute: if any command dirtied power, mark + drain immediately so the
  // next render frame sees a fresh snapshot even when the simulation is paused.
  if (powerInvalidated) {
    world.markPowerDirty();
    world.recomputePowerIfDirty();
  }
  // Same for water — drained whenever waterInvalidated is set (structure edits or road changes).
  if (waterInvalidated) {
    world.markWaterDirty();
    world.recomputeWaterIfDirty();
  }
  // Same for service coverage — drained whenever serviceInvalidated is set (structure edits or road changes).
  if (serviceInvalidated) {
    world.markServiceDirty();
    world.recomputeServiceIfDirty();
  }
  // Same for fire coverage — drained whenever fireInvalidated is set (structure edits or road changes).
  if (fireInvalidated) {
    world.markFireDirty();
    world.recomputeFireIfDirty();
  }
  // Same for hospital coverage — drained whenever hospitalInvalidated is set (structure edits or road changes).
  if (hospitalInvalidated) {
    world.markHospitalDirty();
    world.recomputeHospitalIfDirty();
  }
  // Same for school coverage — drained whenever schoolInvalidated is set (structure edits or road changes).
  if (schoolInvalidated) {
    world.markSchoolDirty();
    world.recomputeSchoolIfDirty();
  }
  // Traffic is mark-only (no eager drain): getTrafficMap() drains on read, so recomputing here
  // would be wasted work — the getter already calls recomputeTrafficIfDirty() lazily.
  // Labor shares the same invalidation set as traffic (it feeds the commute O-D flows) and is
  // likewise mark-only — getLaborMarket() / recomputeTraffic() drain it on read.
  if (trafficInvalidated) {
    world.markTrafficDirty();
    world.markLaborDirty();
  }
  return { changedTiles, affectedTiles, removedBuildingIds, cutBuildingIds };
}

export function executeClick(
  tool: Tool,
  tile: TileCoord,
  world: World
): ToolResult {
  return executeDrag(tool, tile, tile, world);
}

export function executeDrag(
  tool: Tool,
  start: TileCoord,
  end: TileCoord,
  world: World
): ToolResult {
  const tiles = pathForTool(tool, start, end, world).filter((t) =>
    world.getMap().getTile(t.x, t.y)
  );
  if (tiles.length === 0) {
    return { changedTiles: [], affectedTiles: [], removedBuildingIds: [], cutBuildingIds: [] };
  }
  return applyCommands(buildToolCommands(tool, tiles, world, start), world);
}

/** What an action would do, worked out before it is done. */
export interface ActionPlan {
  readonly tool: Tool;
  /** For a terrain tool that changes something, `pathTiles` are the tiles that change. Every tile is rejected when `reason` is 'money' or 'reserve'. */
  readonly preview: ToolPreview;
  /** Tiles on the path. */
  readonly tiles: number;
  /** What is built or taken away, or changing tiles for a terrain tool, which can be more than `tiles`. */
  readonly changes: number;
  readonly cost: number;
  /** The corners that move, with their new heights: for a terrain tool, or under what is built. */
  readonly ground: readonly VertexWrite[];
  /** The part of `cost` for the ground under what is built, or for the walls of zones. 0 for a terrain tool, where all of it is for the ground. */
  readonly groundCost: number;
  /** Treasury when planned, so a sentence with both numbers is consistent. */
  readonly money: number;
  /** The kind of every zone building and placed building the action takes away. */
  readonly removes: readonly (BuildingType | StructureType)[];
  /** Tiles that lose their track and keep what is under it. */
  readonly tracksRemoved: number;
  /** Tiles that lose their bus stop and stay a road. */
  readonly busStopsRemoved: number;
  /** The same of their subway entrance. */
  readonly entrancesRemoved: number;
  /** Tiles of new road over water. */
  readonly bridges: number;
  /** For Rail and Central Station, see railForecast. Null for every other tool and where the action changes nothing. */
  readonly rail: RailForecast | null;
  /** For Central Station, see stationForecast. Null like `rail`. */
  readonly station: StationForecast | null;
  /** For Bus Stop. Null like `rail`. */
  readonly bus: BusForecast | null;
  /** For Subway, see subwayForecast. Null like `rail`. */
  readonly subway: SubwayForecast | null;
  /** Null exactly when the action changes something. */
  readonly reason: Refusal | 'money' | 'reserve' | 'same' | 'nothing' | 'occupied' | 'ground' | null;
  /** With 'building': only yards are in the way, which can go without their buildings. With 'slope': the building of this yard holds the ground. The use of the first one, else null. */
  readonly yard: BuildingType | null;
  /** The zoned land that a park takes: the yard of a building of this use, or 'empty' land without one. Null for all else. */
  readonly takes: BuildingType | 'empty' | null;
  /** Zoned tiles that a road takes. */
  readonly zonesTaken: number;
  /** Zoned tiles that could get a building, or are the garden or yard of one, and would stay empty once a road, a park or a building stands here: its ground tilts theirs, or it cuts them off from their street. */
  readonly spoils: number;
  /** The building works only through a road, and none touches its footprint. No refusal: the road can follow. */
  readonly offRoad: boolean;
  /** Of a power plant: what it makes here, in MW. Null for all else. */
  readonly output: number | null;
  /** Of a ferry terminal: what its visitors would add to what those of the others spend in a month. Null for all else. */
  readonly visitors: number | null;
  /** What a placed building or a road would leave in the treasury, if that is too little to go on; see tooLittleLeft. Else null. */
  readonly leaves: number | null;
  /** Tiles refused as slopes: with zones and parks all that a drag leaves out, also where it changes nothing else. */
  readonly sloped: number;
  /** Land that becomes water, and water that becomes land. Only a terrain tool does that, so both are empty for all else and for what is refused. */
  readonly toWater: readonly TileCoord[];
  readonly toLand: readonly TileCoord[];
}

/** Those of `reshaped` that change between land and water once the corners of `ground` have moved, by World.isWater. */
function shoreChanges(ground: readonly VertexWrite[], reshaped: readonly TileCoord[], world: World): Pick<ActionPlan, 'toWater' | 'toLand'> {
  const terrain = world.getTerrain(), size = terrain.getWidth() + 1;
  const planned = new Map(ground.map(({ vx, vy, height }) => [vy * size + vx, height]));
  const willBeWater = ({ x, y }: TileCoord) => tileVertices(x, y).some(([vx, vy]) => (planned.get(vy * size + vx) ?? terrain.getVertexHeight(vx, vy)) <= SEA_LEVEL);
  const changing = reshaped.filter((tile) => willBeWater(tile) !== world.isWater(tile.x, tile.y));
  return { toWater: changing.filter(willBeWater), toLand: changing.filter((tile) => !willBeWater(tile)) };
}

/** Of the ground under a building at `anchor`, once it is flat. */
function heightAfter(ground: readonly VertexWrite[], { x, y }: TileCoord, world: World): number {
  return ground.find(({ vx, vy }) => vx === x && vy === y)?.height ?? world.getTerrain().getVertexHeight(x, y);
}

/** Why a path gives no commands. */
function whyNoCommands(tool: Tool, tiles: readonly TileCoord[], refusals: readonly Refusal[], world: World): ActionPlan['reason'] {
  const map = world.getMap();
  const refusal = refusals[0] ?? null;
  // Zones and parks go around these, so "bulldoze it first" would be bad advice where ground further along the path is hilly or wet,
  // or for a park zoned, and on a block that has them already.
  if (tool !== Tool.ROAD && (refusal === 'same' || refusal === 'road' || refusal === 'building' || refusal === 'track')) {
    const has = tiles.some(({ x, y }) => {
      const { type } = map.getTile(x, y)!;
      return (isZoneType(type) || type === TileType.PARK) && String(type) === tool;
    });
    return refusals.find((r) => r === 'slope' || r === 'water' || r === 'zone') ?? (has ? 'same' : refusal);
  }
  if (refusal !== null) return refusal;
  if (tool === Tool.BULLDOZE) return 'nothing';
  if (tool !== Tool.TERRAIN_UP && tool !== Tool.TERRAIN_DOWN && tool !== Tool.TERRAIN_LEVEL) return 'same';
  return tiles.every(({ x, y }) => isStructuredCell(world, map.getTile(x, y)!, x, y)) ? 'occupied' : 'ground';
}

/** See ActionPlan.yard. */
function yardInTheWay(refused: readonly TileCoord[], world: World): BuildingType | null {
  let use: BuildingType | null = null;
  for (const tile of refused) {
    if (world.getStructureMap().getStructureAt(tile.x, tile.y) !== null) return null;
    const building = world.getMap().getBuildings().getBuildingAt(tile.x, tile.y);
    if (building === null) continue;
    if (contains(building.structureRect, tile)) return null;
    use ??= building.type;
  }
  return use;
}

/** See ActionPlan.takes. */
function takenZone(tool: Tool, tiles: readonly TileCoord[], world: World): ActionPlan['takes'] {
  if (tool !== Tool.PARK || tiles.length !== 1) return null;
  const [{ x, y }] = tiles;
  return isZoned(world, { x, y }) ? world.getMap().getBuildings().getBuildingAt(x, y)?.type ?? 'empty' : null;
}

/** See ActionPlan.spoils. */
function spoiledZones(tool: Tool, footprint: readonly TileCoord[], ground: readonly VertexWrite[], world: World): number {
  if (tool !== Tool.ROAD && !isStructureType(tool)) return 0;
  const map = world.getMap(), width = map.getWidth(), height = map.getHeight();
  const taken = new Map(footprint.map(({ x, y }) => [y * width + x, tool === Tool.ROAD ? TileType.ROAD : structureTileType(tool)]));
  const uses = new Map(taken);
  // A park in a garden or yard leaves the building the rows in front of it (Map.setTileAndReconcile).
  for (const cut of footprint) {
    const building = map.getBuildings().getBuildingAt(cut.x, cut.y);
    if (building === null) continue;
    const kept = lotInFrontOf(lotBboxOf(building.footprint), building.frontage, cut);
    for (const tile of building.footprint) if (!contains(kept, tile) && !taken.has(tile.y * width + tile.x)) uses.set(tile.y * width + tile.x, map.getTile(tile.x, tile.y)!.type);
  }
  const planned = plannedLand(world, uses, ground);
  const isOpen = (tile: TileCoord, land: GrowthLand) => classifyEmptyZoneSpawnBlock(tile, land, () => true) === null;
  // The way of a lot can lie over a changed tile, or over land that a lot from a changed one takes. In large fields a street can lose
  // land further off than that, but to look at all of them on every move of the mouse takes too long.
  const far = 2 * LOT_MAX_DEPTH, seen = new Uint8Array(width * height);
  let spoiled = 0;
  for (const at of [...footprint, ...tilesTouching(ground, width, height)]) {
    for (let y = Math.max(0, at.y - far); y <= Math.min(height - 1, at.y + far); y++) for (let x = Math.max(0, at.x - far); x <= Math.min(width - 1, at.x + far); x++) {
      const index = y * width + x;
      if (seen[index] === 1) continue;
      seen[index] = 1;
      const tile = map.getTile(x, y)!;
      if (!isZoneType(tile.type) || taken.has(index) || planned.getMap().getBuildings().getBuildingAt(x, y) !== null) continue;
      if (isOpen(tile, world) && !isOpen(tile, planned)) spoiled++;
    }
  }
  return spoiled;
}

/** What the action would do for the trains, by the rules of the simulation. */
export interface RailForecast {
  /** How many more people would take the train: with the new track, or with the new station if tracks joined it and all standing ones. */
  readonly more: number;
  /** The line of the new track has two or more stations. True for a station. */
  readonly joins: boolean;
}

function railForecast(tool: Tool, tiles: readonly TileCoord[], world: World): RailForecast | null {
  if (tool !== Tool.RAIL && tool !== Tool.CENTRAL_STATION) return null;
  const stations = centralStations(world.getStructureMap().iterStructures());
  const flows = world.getLaborMarket().getFlows();
  const rails = world.getRails();
  if (tool === Tool.CENTRAL_STATION) {
    if (stations.length === 0) return null;
    const [anchor] = tiles;
    // The highest id, as the real one will have: at equal distance it counts as the further one.
    const id = Math.max(...stations.map((station) => station.id)) + 1;
    const withNew = [...stations, { id, type: tool, anchor, footprint: structureFootprint(anchor, tool) }];
    return { more: ridersIfJoined(withNew, flows, rails.width) - ridersIfJoined(stations, flows, rails.width), joins: true };
  }
  const after = new TileLayer(rails.width, rails.height);
  for (const cell of rails.cells()) after.set(cell % rails.width, Math.floor(cell / rails.width), true);
  for (const { x, y } of tiles) after.set(x, y, true);
  const first = tiles[0].y * rails.width + tiles[0].x;
  const more = lineRiders(world, world.getEntrances().cells(), after, splitRiders(after, stations, flows)).train - lineRidersNow(world).train;
  return {
    // Fewer where a track gives some of those who change to a train a better way by subway.
    more: Math.max(0, more),
    joins: railLines(after, stations).some((line) => line.stops.length > 1 && line.tiles.includes(first)),
  };
}

/** Who would take the trains and the subway, those who change to a bus included, once `trains` has all who go by train alone. */
function lineRiders(world: World, entrances: readonly number[], rails: TileLayer, trains: Riders): { train: number; subway: number } {
  const stations = centralStations(world.getStructureMap().iterStructures());
  const subway = splitSubway(entrances, stations, rails, trains.drivers);
  const { networks } = world.getBuses();
  const changers = networks.size === 0 ? NO_CHANGERS : splitBus(networks, railSide(entrances, stations, rails), subway.drivers, rails.width, world.getTrafficMap().getUnrelieved()).changers;
  return { train: trains.riders + changers.train, subway: subway.riders + changers.subway };
}

/** The same as it is, as Stats has it. Whoever changes is a rider of the bus as well, and pays once (World.monthlyFares). */
export function lineRidersNow(world: World): { train: number; subway: number } {
  const { changers } = world.getBuses();
  return { train: world.getRiders().riders + changers.train, subway: world.getSubwayRiders().riders + changers.subway };
}

/** What a new entrance would do, by the rules of the simulation. */
export interface SubwayForecast {
  /** 'first': the city has none, and nothing far enough away to ride to. 'near': the same, but it has others. */
  readonly kind: 'first' | 'near' | 'joined';
  /** How many more people would take the subway, those who come by bus included. */
  readonly more: number;
  /** What it digs: to the nearest other entrance. Null for the first one. */
  readonly tunnel: { readonly to: TileCoord; readonly tiles: number } | null;
}

/** For a tile that can carry an entrance and has none. */
export function subwayForecast(world: World, x: number, y: number): SubwayForecast {
  const layer = world.getEntrances(), { width } = layer;
  const nearest = nearestEntrance(layer.cells(), y * width + x, width);
  const more = lineRiders(world, withEntrance(world, x, y), world.getRails(), world.getRiders()).subway - lineRidersNow(world).subway;
  return {
    kind: more > 0 || subwayAt(world, x, y).usable ? 'joined' : nearest === null ? 'first' : 'near',
    more,
    tunnel: nearest && { to: { x: nearest.entrance % width, y: Math.floor(nearest.entrance / width) }, tiles: nearest.tiles },
  };
}

/** What a new Central Station would do besides the trains. */
export interface StationForecast {
  /** 'halved': other stations reach every road with traffic that it reaches. 'none': it reaches no such road. */
  readonly traffic: 'halves' | 'halved' | 'none';
  /** Some building would gain land value or become downtown. */
  readonly buildingsGain: boolean;
}

function stationForecast(footprint: readonly TileCoord[], world: World): StationForecast {
  const own: Structure = { id: -1, type: 'central_station', footprint, anchor: footprint[0] };
  const { fresh, shared } = stationLand(world, own);
  const isBusy = ({ x, y }: TileCoord) => world.getTrafficMap().getCongestion(x, y) > 0;
  return {
    traffic: fresh.some(isBusy) ? 'halves' : shared.some(isBusy) ? 'halved' : 'none',
    buildingsGain: reachOfStructure(world, own)!.buildings.size > 0,
  };
}

function moreVisitors(footprint: readonly TileCoord[], world: World): number {
  const standing = workingHarbours(world, 'ferry_terminal');
  const own: Structure = { id: -1, type: 'ferry_terminal', footprint, anchor: footprint[0] };
  return visitorSpending(world, [...standing, own]) - visitorSpending(world, standing);
}

/**
 * What is left after building `tool` for `cost` and a further `upkeep` a month, less what it brings, if the city could not go on with it: no month
 * adds to it, and once the next one is paid it is less than leastToStart. Never while a blackout goes on, because every month then ends with enough
 * for a plant. A plant that a road touches can end it, or a road once a plant stands, and the help with it.
 */
function tooLittleLeft(tool: Tool, cost: number, upkeep: number, offRoad: boolean, world: World): number | null {
  const left = world.getMoney() - cost;
  const balance = world.monthlyTaxIncome() + world.monthlyFees() - world.monthlyUpkeep() - upkeep;
  const plantStands = isPowerPlant(tool) || world.getStructureMap().getAllStructures().some((s) => isPowerPlant(s.type));
  if (balance > 0 || left + balance >= leastToStart(plantStands)) return null;
  const canEndBlackout = isPowerPlant(tool) ? !offRoad : tool === Tool.ROAD && plantStands;
  return !canEndBlackout && blackout(world) !== null ? null : left;
}

/**
 * Plan a click (`start` equals `end`) or a drag without doing it. It builds the very commands
 * that executeClick and executeDrag apply, so what it says is what happens. Pure.
 * SELECT never acts, so the session does not ask for its plan.
 */
export function planAction(tool: Tool, start: TileCoord, end: TileCoord, world: World): ActionPlan {
  const tiles = pathForTool(tool, start, end, world).filter((t) => world.getMap().getTile(t.x, t.y));
  const way = tool === Tool.RAIL && tiles.length === 0 ? trackWay(world, start, end) : null;
  const noTrack = way !== null && 'refusal' in way ? way : null;
  const layout = layOut(tool, tiles, world);
  const commands = tiles.length === 0 ? [] : buildToolCommands(tool, tiles, world, start, layout);
  const cost = commands.reduce((sum, c) => sum + commandCost(c, world), 0);
  const money = world.getMoney();

  let preview = buildToolPreview(tool, tiles, world, layout);
  let offRoad = false;
  // A longer path is one of parks, which stand on one tile each.
  const footprint = isStructureType(tool) && tiles.length === 1 ? structureFootprint(tiles[0], tool) : null;
  if (footprint !== null && isStructureType(tool)) {
    // The path is the anchor alone, and one refused cell refuses the whole building.
    preview = { ...preview, pathTiles: footprint, rejected: preview.rejected.length > 0 ? footprint : [] };
    offRoad = worksThroughRoad(tool) && !touchesRoad(world.getMap(), footprint);
  }
  const groundwork = commands.filter((c) => c.kind === 'vertex-edit');
  const ground = groundwork.flatMap((c) => c.writes);
  const builds = commands.length - groundwork.length;
  // Under a road, zone or building the preview stays that of what is built, and so does the reach of a shop or station (plannedReach).
  const reshaped = builds > 0 ? [] : tilesTouching(ground, world.getTerrain().getWidth(), world.getTerrain().getHeight());
  if (reshaped.length > 0) preview = { ...preview, pathTiles: reshaped };

  let reason: ActionPlan['reason'];
  if (noTrack !== null) {
    reason = noTrack.refusal;
    // There a click is only a drag that has not left yet, so nothing turns red.
    const refused = !['same', 'one-station', 'lone', 'off-map'].includes(noTrack.refusal);
    preview = { ...preview, pathTiles: reason === 'off-map' ? [] : [noTrack.at], rejected: refused ? [noTrack.at] : [], allOrNothingBlocked: refused };
  } else if (tiles.length === 0) reason = 'off-map';
  else if (commands.length === 0) reason = whyNoCommands(tool, tiles, tiles.flatMap((tile) => preview.refused.get(tile) ?? []), world);
  else {
    reason = whyNotPaid(commands, cost, world);
    if (reason !== null) preview = { ...preview, rejected: preview.pathTiles, affectedBuildingIds: new Set() };
  }

  const paved = commands.flatMap((c) => (c.kind === 'tile' && c.tile.type === TileType.ROAD ? [c] : []));
  const bridges = paved.filter((c) => world.isWater(c.x, c.y)).length;
  // A landmark comes too late to need the warning: its city has long earned a living.
  let addedUpkeep: number | null = null;
  if (isStructureType(tool)) addedUpkeep = isLandmark(tool) ? null : builds * structureUpkeep(tool);
  else if (tool === Tool.ROAD) addedUpkeep = bridges * BRIDGE_UPKEEP + (builds - bridges) * ROAD_UPKEEP;

  const visitors = tool === Tool.FERRY_TERMINAL && footprint !== null && reason !== 'shore' ? moreVisitors(footprint, world) : null;

  return {
    tool,
    preview,
    tiles: tiles.length,
    changes: builds || reshaped.length,
    cost,
    ground,
    groundCost: builds === 0 ? 0 : groundwork.reduce((sum, c) => sum + commandCost(c, world), 0) + commands.reduce((sum, c) => sum + wallCost(c, world), 0),
    money,
    removes: [
      ...[...preview.affectedBuildingIds].map((id) => world.getMap().getBuildings().getBuilding(id)!.type),
      ...commands.flatMap((c) => (c.kind === 'remove-structure' ? [world.getStructureMap().getStructure(c.structureId)!.type] : [])),
    ],
    tracksRemoved: commands.filter((c) => c.kind === 'track' && !c.on).length,
    busStopsRemoved: commands.filter((c) => c.kind === 'bus-stop' && !c.on).length,
    entrancesRemoved: commands.filter((c) => c.kind === 'entrance' && !c.on).length,
    bridges,
    rail: reason === null ? railForecast(tool, tiles, world) : null,
    station: reason === null && tool === Tool.CENTRAL_STATION ? stationForecast(preview.pathTiles, world) : null,
    bus: reason === null && tool === Tool.BUS_STOP ? busForecast(world, tiles[0].x, tiles[0].y) : null,
    subway: reason === null && tool === Tool.SUBWAY ? subwayForecast(world, tiles[0].x, tiles[0].y) : null,
    reason,
    yard: reason === 'building' || reason === 'slope' ? yardInTheWay(preview.rejected, world) : null,
    takes: reason === null ? takenZone(tool, tiles, world) : null,
    zonesTaken: reason === null ? paved.filter((c) => isZoned(world, c)).length : 0,
    spoils: reason === null ? spoiledZones(tool, footprint ?? commands.flatMap((c) => ('x' in c ? [c] : [])), ground, world) : 0,
    offRoad,
    visitors,
    output: isPowerPlant(tool) && tiles.length > 0 ? plantOutput(tool, heightAfter(ground, tiles[0], world)) : null,
    leaves: reason === null && addedUpkeep !== null ? tooLittleLeft(tool, cost, addedUpkeep - (offRoad ? 0 : visitors ?? 0), offRoad, world) : null,
    sloped: [...preview.refused.values()].filter((refusal) => refusal === 'slope').length,
    ...shoreChanges(ground, reason === null ? reshaped : [], world),
  };
}

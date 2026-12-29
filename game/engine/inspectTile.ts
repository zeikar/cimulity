/**
 * Tile inspector for the SELECT-tool info panel.
 *
 * Gathers a snapshot of everything the UI shows about a tile by
 * reading core maps. Lives in engine because it reads across several core
 * maps (tiles, power, water, service coverage, fire coverage, hospital coverage,
 * school coverage, land value, traffic, buildings, structures) — the same downward read direction the
 * dispatcher uses.
 *
 * Land value is recomputed lazily (dirtied on edits, drained on the next
 * tick), so a fresh edit while paused would otherwise read a stale value.
 * We drain the dirty cache before snapshotting so the panel always reflects
 * the current map — power, water, and service coverage are already drained
 * eagerly by the dispatcher.
 */

import { bridgeSpans, type LongBridge } from '../core/bridgeSpans';
import { buildingUpkeep, type World } from '../core/World';
import { buildingTax } from '../core/taxes';
import { busNetworkAt } from '../core/buses';
import { CHANGE_WALK, changePlaces, joinedAt, railSideOf } from '../core/changes';
import type { Joined } from '../core/changes';
import { distance } from '../core/riders';
import { entranceId, isOnSubway, subwayAt } from '../core/subway';
import type { SubwayNetwork } from '../core/subway';
import type { TileCoord } from '../types/coordinates';
import { TileType, isZoneType } from '../core/Tile';
import { doorOf } from '../core/Building';
import type { Building, BuildingType } from '../core/Building';
import { isHarbour, isLandmark, isPowerPlant } from '../core/StructureMap';
import { visitorSpending } from '../core/visitors';
import type { Structure, StructureType } from '../core/StructureMap';
import { parkEffect, parkRadius, zoneKindLoss } from '../core/LandValueMap';
import { centralStations } from '../core/downtown';
import { hasShips, isLandlocked, seaLanes, workingHarbours } from '../core/harbour';
import { railLines, railNetworks } from '../core/railway';
import { GROWTH_DEMAND_THRESHOLD } from '../core/Demand';
import { growthBlockers, type GrowthBlocker } from '../core/growthBlockers';
import { JOINED_MAX_TILES } from '../core/growthConstants';
import { isGrownToJoin } from '../core/mergePolicy';
import { hasPowerBeside, isBuildingPowered } from '../core/PowerMap';
import { isShort, outputOf, powerUse } from '../core/powerPlants';
import type { PowerUse } from '../core/powerPlants';
import { isBuildingWatered } from '../core/WaterMap';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '../core/ServiceCoverageMap';
import { buildingCapacity } from '../core/buildingCapacity';
import { contains, lotBboxOf } from '../core/buildingFootprint';
import { ORTHOGONAL, touchesRoad } from '../core/roadGraph';
import { landAllowance, type LandAllowance } from '../core/landAllowance';
import { classifyEmptyZoneSpawnBlock, lotWidthAlongFrontage } from '../core/zoneGrowth';
import { canStand, structureFootprint } from '../tools/ToolActions';

export interface TileBuildingInfo {
  readonly type: BuildingType;
  readonly level: number;
  readonly density: 0 | 1 | 2;
  readonly abandoned: boolean;
  /** Workforce/population units this building contributes — buildingCapacity(b), pure geometry. */
  readonly capacity: number;
  /** What it pays and what serving it costs in a month; both 0 while abandoned. */
  readonly tax: number;
  readonly upkeep: number;
  /** A road touches it on any side, which is enough to bring power. */
  readonly besideRoad: boolean;
  /** Its lot in tiles: along its street, and away from it. */
  readonly land: { readonly width: number; readonly depth: number };
  /** What this land may carry. In an older city a building can be denser. */
  readonly allowed: LandAllowance;
  /** 3 by 3 tiles or more, so it joins no other: a giant would leave only a strip beside it, too small for the second skyscraper. Only one from an older city can stand there. */
  readonly largest: boolean;
  /** Its level and size let it join its neighbours, whatever land value and services say. */
  readonly joins: boolean;
  /** A shop fits right beside its street corner, on ground that at most the garden of a neighbour covers. */
  readonly roomForShop: boolean;
  /** Null where no park can stand right beside its door. */
  readonly parkBeside: {
    /** Land value that it adds, at the worst of the places there. */
    readonly gain: number;
    /** Every place there is the garden of a building. */
    readonly onYard: boolean;
  } | null;
  /** Tiles by road from its door to the nearest free place for a service; null where none is in reach of one. */
  readonly serviceSite: number | null;
  /** Why it does not take its next growth step, first reason first; empty when nothing is in the way. */
  readonly blockers: readonly GrowthBlocker[];
}

/** Why no building stands on an empty zone; 'soon' when nothing is in the way. */
export type EmptyZoneState = 'road' | 'power' | 'slope' | 'shortage' | 'demand' | 'soon';

/** Of an entrance or a station. */
export interface BusChange {
  /** The bus stops beside it. */
  readonly stops: number;
  /** Who changes here. */
  readonly changes: number;
}

/**
 * Readout for the SELECT-tool panel.
 *
 * WHICH CELL a field describes depends on its kind, mirroring the split World.tick gates on.
 * The GRADED fields (`landValue`, `congestionPenalty`, `industryLoss`, `plantLoss`, `airportLoss`, `shopGain`, `waterGain`, `amenityGain`, and the four
 * `*Coverage` / `*Covered` pairs) are read at the STREET CORNER of the building (`doorOf`) when one occupies the tile,
 * because that is the cell the growth gates evaluate, and at the clicked cell otherwise. `powered` / `watered`
 * do NOT follow that rule: a building has them if any footprint cell does, everything else
 * reports the clicked cell. Structures neither use nor need them.
 */
export interface TileInfo {
  readonly x: number;
  readonly y: number;
  readonly type: TileType;
  readonly powered: boolean;
  readonly watered: boolean;
  /** Police-service coverage in [0, 1]. */
  readonly coverage: number;
  /** True when the raw coverage meets the simulation gate threshold (same gate as growth). */
  readonly serviceCovered: boolean;
  /** Fire-service coverage in [0, 1]. */
  readonly fireCoverage: number;
  /** True when the raw fire coverage meets the simulation gate threshold (same gate as growth). */
  readonly fireServiceCovered: boolean;
  /** Hospital-service coverage in [0, 1]. */
  readonly hospitalCoverage: number;
  /** True when the raw hospital coverage meets the simulation gate threshold (same gate as growth). */
  readonly hospitalServiceCovered: boolean;
  /** School-service coverage in [0, 1]. */
  readonly schoolCoverage: number;
  /** True when the raw school coverage meets the simulation gate threshold (same gate as growth). */
  readonly schoolServiceCovered: boolean;
  /** Land value in [0, 1] — compared against landValueNeeded by the growth gates. */
  readonly landValue: number;
  /** Applied land-value penalty from road congestion, in [0, 1] — same unit as `landValue`. */
  readonly congestionPenalty: number;
  /** Land value that nearby industry takes, and that nearby shops add; same unit, 0 on commercial and industrial zones. */
  readonly industryLoss: number;
  /** The same of a coal or nuclear plant, and of an airport; only the strongest of the three takes any. */
  readonly plantLoss: number;
  readonly airportLoss: number;
  readonly shopGain: number;
  /** Land value that water nearby adds to what parks and stations give. */
  readonly waterGain: number;
  /** What the strongest park, water or station nearby gives. */
  readonly amenityGain: number;
  /** How far every park of the city reaches now. */
  readonly parkRadius: number;
  /** Tiles of road at which the cover of a service falls to 0 now. */
  readonly serviceRange: number;
  /** Congestion of this road tile in [0, 1]; 0 off the road. */
  readonly traffic: number;
  readonly ground: 'flat' | 'slope' | 'water';
  /** The kind of long bridge that this tile is part of. */
  readonly bridge: LongBridge | null;
  /** Null when this is not a zone, or a building stands on it. */
  readonly emptyZone: EmptyZoneState | null;
  /** Grown building occupying this tile, if any. */
  readonly building: TileBuildingInfo | null;
  /** Player-placed structure (e.g. power plant) occupying this tile, if any. */
  readonly structure: {
    readonly type: StructureType;
    /** A road touches it; without one a plant, tower or service reaches nobody. For a landmark: a road with power, without which it is dark at night. */
    readonly connected: boolean;
    /** Null for everything but a central station. */
    readonly rail: {
      /** Tracks join it to another station. */
      readonly joined: boolean;
      /** Who gets on or off here to go to work. */
      readonly riders: number;
      /** Another station stands. */
      readonly others: boolean;
      /** One tile of track touches both this station and another one. */
      readonly across: boolean;
    } | null;
    /** Null for everything but a central station from which people can ride the subway. */
    readonly subway: { readonly riders: number } | null;
    /** Null for everything but a central station where one can change to the bus. */
    readonly bus: BusChange | null;
    /** Null for everything but a power plant: what it makes beside a road, in MW, and what the whole city uses and has. */
    readonly plant: { readonly output: number; readonly city: PowerUse } | null;
    /** Null for everything but a harbour: whether ships can reach it. 'dry': none can, because no water is left before its quay. */
    readonly ships: boolean | 'dry' | null;
    /** Null for everything but a ferry terminal that works: what its visitors spend a month. */
    readonly visitors: number | null;
  } | null;
  /** Null without a bus stop on this tile. */
  readonly busStop: {
    /** The other stops of its network. */
    readonly joined: number;
    /** Its network has two stops far enough apart to ride between. */
    readonly usable: boolean;
    /** Who gets on or off here to go to work. */
    readonly riders: number;
    /** What it joins, or else another stop of its network, and how many change here; null where they change at that other one. */
    readonly joins: { readonly line: Joined['line']; readonly changes: number | null } | null;
    /** The road here would be half full if nobody rode, so fewer take the bus. */
    readonly slow: boolean;
  } | null;
  /** Null without a subway entrance on this tile. */
  readonly entrance: (SubwayNetwork & { readonly riders: number; /** Null where one cannot change. */ readonly bus: BusChange | null }) | null;
  /** Null without a track over this tile. */
  readonly rail: {
    /** Its line has two or more stations. */
    readonly trains: boolean;
  } | null;
}

/** Whether all ground in the box with these two corners is flat, dry and equally high, as a lot must be. */
function isFlat(world: World, a: TileCoord, b: TileCoord): boolean {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return world.getTerrain().isFlatArea(x, y, Math.abs(a.x - b.x) + 1, Math.abs(a.y - b.y) + 1, (cx, cy) => world.isWater(cx, cy));
}

function emptyZoneState(world: World, coord: TileCoord, type: BuildingType): EmptyZoneState {
  const power = world.getPowerMap();
  const block = classifyEmptyZoneSpawnBlock(coord, world, (x, y) => power.isPowered(x, y));
  if (block !== null) return block;
  // A lot starts at a road and stops at the first slope, so one in between keeps this tile empty as well.
  if (classifyEmptyZoneSpawnBlock(coord, world, (x, y) => power.isPowered(x, y) && isFlat(world, coord, { x, y })) !== null) return 'slope';
  if (isShort(powerUse(world))) return 'shortage';
  return world.getDemand()[type] <= GROWTH_DEMAND_THRESHOLD ? 'demand' : 'soon';
}

function hasRoomForShop(world: World, building: Building): boolean {
  const map = world.getMap(), door = doorOf(building);
  return [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => {
    const at = { x: door.x + dx, y: door.y + dy };
    if (!touchesRoad(map, [at]) || map.getTile(at.x, at.y)?.type === TileType.ROAD || !world.canBuildAt(at.x, at.y, 1, 1)) return false;
    if (world.getRails().has(at.x, at.y) || world.getStructureMap().getStructureAt(at.x, at.y) !== null) return false;
    const there = map.getBuildings().getBuildingAt(at.x, at.y);
    return there === null || (there.id !== building.id && !contains(there.structureRect, at));
  }));
}

/** Beside any tile of its side at the street: nobody can know that the first one counts as the door. */
function parkBeside(world: World, building: Building): TileBuildingInfo['parkBeside'] {
  const { structureRect: { x, y, w, h }, frontage } = building;
  const map = world.getMap(), door = doorOf(building), radius = parkRadius(world.getStructureMap().iterStructures());
  const [right, bottom] = frontage === 'N' || frontage === 'S' ? [x + w - 1, door.y] : [door.x, y + h - 1];
  const gains: number[] = [];
  let onYard = true;
  for (let ty = door.y - 1; ty <= bottom + 1; ty++) for (let tx = door.x - 1; tx <= right + 1; tx++) {
    const at = { x: tx, y: ty };
    if (!canStand(world, 'park', at)) continue;
    gains.push(parkEffect(Math.max(Math.abs(tx - door.x), Math.abs(ty - door.y)), radius) - world.getLandValue().getAmenityGain(door.x, door.y) - zoneKindLoss(map, door, at));
    onYard &&= map.getBuildings().getBuildingAt(tx, ty) !== null;
  }
  return gains.length === 0 ? null : { gain: Math.min(...gains), onYard };
}

/** Along the same roads as the cover. Of the four services any will do: all take the same land. */
function serviceSite(world: World, building: Building): number | null {
  const map = world.getMap(), type = 'hospital', seen = new Set<number>();
  const roadsBeside = (cells: TileCoord[]) => cells.flatMap(({ x, y }) => ORTHOGONAL.map(({ dx, dy }) => ({ x: x + dx, y: y + dy }))).filter(({ x, y }) => {
    const key = y * map.getWidth() + x;
    return map.getTile(x, y)?.type === TileType.ROAD && !seen.has(key) && seen.add(key);
  });
  // Every place that covers a tile beside the road; those that cover the road itself are refused.
  const hasPlace = ({ x, y }: TileCoord) => ORTHOGONAL.some(({ dx, dy }) => structureFootprint({ x: x + dx - 1, y: y + dy - 1 }, type).some((at) => canStand(world, type, at)));
  let roads = roadsBeside([doorOf(building)]);
  for (let way = 0; way < world.serviceRange() && roads.length > 0; way++) {
    if (roads.some(hasPlace)) return way;
    roads = roadsBeside(roads);
  }
  return null;
}

/**
 * Building readout. Pulled out of the return-object ternary because `lot`
 * (lotBboxOf(building.footprint)) is shared by two fields (land,
 * allowed) but only exists inside the nullable `building` branch — a
 * helper avoids an IIFE or a hoisted `const lot` plus a non-null assertion.
 */
function buildingInfo(world: World, building: Building, powered: boolean): TileBuildingInfo {
  const lot = lotBboxOf(building.footprint);
  const width = lotWidthAlongFrontage(lot, building.frontage);
  return {
    type: building.type,
    level: building.level,
    density: building.density,
    abandoned: building.abandoned,
    capacity: buildingCapacity(building),
    tax: buildingTax(building, world.getTaxRate(), powered),
    upkeep: buildingUpkeep(building),
    besideRoad: touchesRoad(world.getMap(), building.footprint),
    land: { width, depth: (lot.w * lot.h) / width },
    allowed: landAllowance(lot, building.frontage),
    largest: Math.min(building.structureRect.w, building.structureRect.h) >= JOINED_MAX_TILES,
    joins: isGrownToJoin(building),
    roomForShop: hasRoomForShop(world, building),
    parkBeside: parkBeside(world, building),
    serviceSite: serviceSite(world, building),
    blockers: growthBlockers(world, building),
  };
}

function isConnected(world: World, { type, footprint }: Structure): boolean {
  return isLandmark(type) ? hasPowerBeside(world.getPowerMap(), lotBboxOf(footprint)) : touchesRoad(world.getMap(), footprint);
}

/** Who gets on or off at this entrance or station, those who come or go on by bus included. */
function ridersOn(line: 'train' | 'subway', world: World, id: number): number {
  const { byStop } = line === 'train' ? world.getRiders() : world.getSubwayRiders();
  return (byStop.get(id) ?? 0) + (world.getBuses().changers.atRail.get(id)?.[line] ?? 0);
}

function stationRail(world: World, { id, type }: Structure): NonNullable<TileInfo['structure']>['rail'] {
  if (type !== 'central_station') return null;
  const stations = centralStations(world.getStructureMap().iterStructures());
  const lines = railLines(world.getRails(), stations);
  return {
    joined: railNetworks(lines).has(id),
    riders: ridersOn('train', world, id),
    others: stations.length > 1,
    across: lines.some(({ stops }) => {
      const own = stops.find(({ station }) => station.id === id);
      return own !== undefined && stops.some((stop) => stop !== own && stop.at === own.at);
    }),
  };
}

function shipsAt(world: World, harbour: Structure): boolean | 'dry' {
  return hasShips(world, harbour, seaLanes(world)) || (isLandlocked(world, harbour) && 'dry');
}

function visitorsOf(world: World, structure: Structure): number | null {
  if (structure.type !== 'ferry_terminal') return null;
  const working = workingHarbours(world, 'ferry_terminal').filter(({ id }) => id === structure.id);
  return working.length === 0 ? null : visitorSpending(world, working);
}

function hasTrains(world: World, { x, y }: TileCoord): boolean {
  const rails = world.getRails();
  const lines = railLines(rails, centralStations(world.getStructureMap().iterStructures()));
  return lines.some(({ tiles, stops }) => stops.length > 1 && tiles.includes(y * rails.width + x));
}

/** `id` is that of an entrance or a station on rails. */
function busChange(world: World, id: number): BusChange | null {
  const place = changePlaces(railSideOf(world)).find((stop) => stop.id === id);
  if (place === undefined) return null;
  const layer = world.getBusStops(), { width } = layer;
  const stops = layer.cells().filter((cell) => distance(place, { x: cell % width, y: Math.floor(cell / width), w: 1, h: 1 }) <= CHANGE_WALK).length;
  return { stops, changes: world.getBuses().changers.atRail.get(id)?.change ?? 0 };
}

function busStopInfo(world: World, { x, y }: TileCoord): TileInfo['busStop'] {
  if (!world.getBusStops().has(x, y)) return null;
  const { others, runs } = busNetworkAt(world, x, y);
  const width = world.getMap().getWidth(), cell = y * width + x;
  const { byStop, changers } = world.getBuses();
  const own = joinedAt(world, [{ x, y }]), joins = own ?? joinedAt(world, others.map((stop) => ({ x: stop % width, y: Math.floor(stop / width) })));
  return { joined: others.length, usable: runs, riders: byStop.get(cell) ?? 0, joins: joins && { line: joins.line, changes: own && (changers.atStop.get(cell) ?? 0) }, slow: world.getTrafficMap().getUnrelieved()[cell] >= 128 };
}

function entranceInfo(world: World, { x, y }: TileCoord): TileInfo['entrance'] {
  const layer = world.getEntrances();
  if (!layer.has(x, y)) return null;
  const id = entranceId(y * layer.width + x);
  return { ...subwayAt(world, x, y), riders: ridersOn('subway', world, id), bus: busChange(world, id) };
}

/**
 * Snapshot the inspectable state of a single tile. Returns null for
 * out-of-bounds coordinates (no tile exists there).
 */
export function inspectTile(world: World, coord: TileCoord): TileInfo | null {
  const tile = world.getMap().getTile(coord.x, coord.y);
  if (tile === null) return null;

  // Drain the lazily-recomputed land-value cache so an edit made while paused
  // is reflected immediately instead of showing the pre-edit value.
  world.recomputeLandValueIfDirty();

  const map = world.getMap();
  const building = map.getBuildings().getBuildingAt(coord.x, coord.y);
  const structure = world.getStructureMap().getStructureAt(coord.x, coord.y);

  // A building counts as served if ANY footprint cell is (isBuildingPowered / isBuildingWatered) —
  // the predicate growth uses; per-cell would falsely show interior tiles as unserved even though
  // the building is served. Any other tile reports its own cell.
  const powered = building ? isBuildingPowered(building, world.getPowerMap()) : world.getPowerMap().isPowered(coord.x, coord.y);
  const watered = building ? isBuildingWatered(building, world.getWaterMap()) : world.getWaterMap().isWatered(coord.x, coord.y);

  // GRADED readouts — land value, its losses and shop gain, and the four service coverages —
  // resolve at the street corner of the building. World.tick states the split this mirrors: "Graded
  // fields (land value, coverage) gate at the STREET CORNER; binary fields (power, water) scan the
  // FOOTPRINT." Power and water above are that binary half and correctly scan the footprint.
  // Reporting a graded field at the clicked cell would show a threshold as cleared that the
  // deciding cell has not — these fields step across a lot at a park or coverage edge — so a
  // player would read an open gate and wait for growth that cannot fire.
  const gradedCoord = building ? doorOf(building) : coord;

  const coverageRaw = world.getServiceCoverageMap().getCoverage(gradedCoord.x, gradedCoord.y);
  const fireRaw = world.getFireCoverageMap().getCoverage(gradedCoord.x, gradedCoord.y);
  const hospitalRaw = world.getHospitalCoverageMap().getCoverage(gradedCoord.x, gradedCoord.y);
  const schoolRaw = world.getSchoolCoverageMap().getCoverage(gradedCoord.x, gradedCoord.y);

  return {
    x: coord.x,
    y: coord.y,
    type: tile.type,
    powered,
    watered,
    coverage: coverageRaw / 255,
    serviceCovered: coverageRaw >= SERVICE_COVERAGE_THRESHOLD_RAW,
    fireCoverage: fireRaw / 255,
    fireServiceCovered: fireRaw >= SERVICE_COVERAGE_THRESHOLD_RAW,
    hospitalCoverage: hospitalRaw / 255,
    hospitalServiceCovered: hospitalRaw >= SERVICE_COVERAGE_THRESHOLD_RAW,
    schoolCoverage: schoolRaw / 255,
    schoolServiceCovered: schoolRaw >= SERVICE_COVERAGE_THRESHOLD_RAW,
    landValue: world.getLandValue().getValue(gradedCoord.x, gradedCoord.y),
    congestionPenalty: world.getLandValue().getCongestionPenalty(gradedCoord.x, gradedCoord.y),
    industryLoss: world.getLandValue().getIndustryLoss(gradedCoord.x, gradedCoord.y),
    plantLoss: world.getLandValue().getPlantLoss(gradedCoord.x, gradedCoord.y),
    airportLoss: world.getLandValue().getAirportLoss(gradedCoord.x, gradedCoord.y),
    shopGain: world.getLandValue().getShopGain(gradedCoord.x, gradedCoord.y),
    waterGain: world.getLandValue().getWaterGain(gradedCoord.x, gradedCoord.y),
    amenityGain: world.getLandValue().getAmenityGain(gradedCoord.x, gradedCoord.y),
    parkRadius: parkRadius(world.getStructureMap().iterStructures()),
    serviceRange: world.serviceRange(),
    traffic: world.getTrafficMap().getCongestionNormalized(coord.x, coord.y),
    ground: world.isWater(coord.x, coord.y) ? 'water' : isFlat(world, coord, coord) ? 'flat' : 'slope',
    bridge: world.isBridge(coord.x, coord.y) ? bridgeSpans(world).find(({ tiles }) => tiles.some(({ x, y }) => x === coord.x && y === coord.y))?.kind ?? null : null,
    emptyZone: isZoneType(tile.type) && !building ? emptyZoneState(world, coord, tile.type.replace('zone_', '') as BuildingType) : null,
    building: building ? buildingInfo(world, building, powered) : null,
    structure: structure ? { type: structure.type, connected: isConnected(world, structure), rail: stationRail(world, structure), subway: structure.type === 'central_station' && isOnSubway(world, structure) ? { riders: ridersOn('subway', world, structure.id) } : null, bus: structure.type === 'central_station' ? busChange(world, structure.id) : null, plant: isPowerPlant(structure.type) ? { output: outputOf(world, structure), city: powerUse(world) } : null, ships: isHarbour(structure.type) ? shipsAt(world, structure) : null, visitors: visitorsOf(world, structure) } : null,
    busStop: busStopInfo(world, coord),
    entrance: entranceInfo(world, coord),
    rail: world.getRails().has(coord.x, coord.y) ? { trains: hasTrains(world, coord) } : null,
  };
}

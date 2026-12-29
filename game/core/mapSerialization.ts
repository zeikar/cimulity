/**
 * World-envelope (de)serialization.
 *
 * v21 is native; v20 and earlier are rejected; `worldStore` falls back to a fresh
 * procedural world. `t[]` accepts only
 * the current `TileType` enum; coherence (water ⇒ GRASS or ROAD && no building footprint) is checked after
 * staging validation and before commit. `serializeWorld` does NOT validate coherence —
 * it serializes the in-memory `World` as-is; `devApi.seedScene` is the only legitimate
 * producer of incoherent worlds and the load-side rejection is the safety net.
 */

import { TileType, createTile, isZoneType } from './Tile';
import { World, ZONE_MAX_LEVEL } from './World';
import { isBuildingType, tileTypeFromBuildingType } from './Building';
import { isCanonicalFootprintRect, isStructureRectInLot, lotBboxOf } from './buildingFootprint';
import { isImpossible } from './landAllowance';
import type { Frontage, Rect } from './buildingFootprint';
import type { Building } from './Building';
import { Terrain, SEA_LEVEL } from './Terrain';
import { WAYS, quayOf, wayOf } from './harbour';
import { isHarbour, isStructureType, structureFootprintSize } from './StructureMap';
import type { Structure, StructureType } from './StructureMap';
import { isValidFundingPerMille } from './serviceFunding';
import { MAP_SIZES } from './mapSizes';
import { isValidMilestone } from './milestones';
import { isTaxRate } from './taxes';
import { canCarryStop } from './buses';
import { canCarryTrack, wouldBranch } from './railway';

/**
 * World-envelope version — owned by serializeWorld/deserializeWorldInto.
 * This is the `v` value written to disk. Only native v21 saves are accepted.
 *
 * Bumped 20 -> 21 because the envelope gains `ms` (the highest milestone reached) and `t[]`/`s[]`
 * gain `central_station`; the highest milestone cannot be derived from a v20 save, so per
 * CLAUDE.md's "no migration" rule it is rejected outright rather than backfilled with a default.
 *
 * `tx` (the tax rates) came later without a bump, and that is no migration: there is no old format and no second
 * code path. A save without it means Normal, now and later, and a city on Normal is still written without it.
 * `rl` (the tracks), `bs` (the bus stops) and `se` (the subway entrances) came the same way: a save without one has none,
 * and a city without any is written without it. `o` (the tile where the city began) too: without it that is 0, 0.
 */
export const WORLD_SAVE_VERSION = 21;

/**
 * Maps a StructureType to its corresponding TileType — single source of truth so
 * validateStructuresArray and CommandDispatcher never hard-code the mapping.
 */
export function structureTileType(type: StructureType): TileType {
  switch (type) {
    case 'power_plant': return TileType.POWER_PLANT;
    case 'wind_turbine': return TileType.WIND_TURBINE;
    case 'solar_farm': return TileType.SOLAR_FARM;
    case 'nuclear_plant': return TileType.NUCLEAR_PLANT;
    case 'fusion_plant': return TileType.FUSION_PLANT;
    case 'water_tower': return TileType.WATER_TOWER;
    case 'police_station': return TileType.POLICE_STATION;
    case 'fire_station': return TileType.FIRE_STATION;
    case 'hospital': return TileType.HOSPITAL;
    case 'school': return TileType.SCHOOL;
    case 'park': return TileType.PARK;
    case 'central_station': return TileType.CENTRAL_STATION;
    case 'botanical_garden': return TileType.BOTANICAL_GARDEN;
    case 'sky_tower': return TileType.SKY_TOWER;
    case 'harbour': return TileType.HARBOUR;
    case 'ferry_terminal': return TileType.FERRY_TERMINAL;
    case 'airport': return TileType.AIRPORT;
  }
}

/** All tile types that belong exclusively to a structure footprint; used by orphan-tile sweep.
 *  Must stay in sync with structureTileType() — every StructureType must have its tile here. */
const STRUCTURE_TILE_TYPES = new Set([TileType.POWER_PLANT, TileType.WIND_TURBINE, TileType.SOLAR_FARM, TileType.NUCLEAR_PLANT, TileType.FUSION_PLANT, TileType.WATER_TOWER, TileType.POLICE_STATION, TileType.FIRE_STATION, TileType.HOSPITAL, TileType.SCHOOL, TileType.PARK, TileType.CENTRAL_STATION, TileType.BOTANICAL_GARDEN, TileType.SKY_TOWER, TileType.HARBOUR, TileType.FERRY_TERMINAL, TileType.AIRPORT]);

const VALID_TILE_TYPES = new Set<string>(Object.values(TileType));

/**
 * Wire format for one structure entry in `s[]`.
 * Compact tuple-array style: { id, type, foot: [[x,y],...], anc: [x,y] }.
 */
interface StructureSaveEntry {
  id: number;
  type: string;             // a StructureType
  foot: [number, number][]; // as many cells as structureFootprintSize has
  anc: [number, number];
  way?: [number, number];   // of every harbour and nothing else
}

/**
 * Wire format for one building entry in `b[]`.
 * Compact tuple-array style: { id, type, foot: [[x,y],...], anc: [x,y], lvl, den, age, f, sr: [x,y,w,h], ab }.
 */
interface BuildingSaveEntry {
  id: number;
  type: string;
  foot: [number, number][];
  anc: [number, number];
  lvl: number;
  den: number;
  age: number;
  f: Frontage;
  sr: [number, number, number, number]; // [x, y, w, h] of structureRect
  ab: boolean;                          // abandoned flag (v18+)
}

/**
 * Serialize the full world state to a JSON string.
 * Always emits `v: WORLD_SAVE_VERSION` (= 21).
 * Does NOT validate coherence — the in-memory world is serialized as-is.
 *
 * `b[]` and `s[]` are both sorted by id ascending for deterministic byte-equality across round-trips.
 */
export function serializeWorld(world: World): string {
  const map = world.getMap();
  const buildings = map.getBuildings();

  const w = map.getWidth();
  const h = map.getHeight();
  const tiles = [...map.iterateTiles()];
  const t = tiles.map((tile) => tile.type);
  const l = tiles.map((tile) => {
    if (!isZoneType(tile.type)) return 0;
    const building = buildings.getBuildingAt(tile.x, tile.y);
    return building !== null ? building.level : 0;
  });

  const allBuildings = [...buildings.getAllBuildings()].sort((a, b) => a.id - b.id);
  const b: BuildingSaveEntry[] = allBuildings.map((building) => ({
    id: building.id,
    type: building.type,
    foot: building.footprint.map(({ x, y }) => [x, y] as [number, number]),
    anc: [building.anchor.x, building.anchor.y],
    lvl: building.level,
    den: building.density,
    age: building.age,
    f: building.frontage,
    sr: [building.structureRect.x, building.structureRect.y, building.structureRect.w, building.structureRect.h] as [number, number, number, number],
    ab: building.abandoned,
  }));

  const allStructures = [...world.getStructureMap().getAllStructures()].sort((a, b) => a.id - b.id);
  const s: StructureSaveEntry[] = allStructures.map((structure) => ({
    id: structure.id,
    type: structure.type,
    foot: structure.footprint.map(({ x, y }) => [x, y] as [number, number]),
    anc: [structure.anchor.x, structure.anchor.y],
    ...(isHarbour(structure.type) && { way: [wayOf(structure).x, wayOf(structure).y] as [number, number] }),
  }));

  // Both, because one value would let a reload bring a choice into force before the month ends.
  const tx = [world.getTaxRate(), world.getNextTaxRate()];

  const { x, y } = world.getOrigin();

  const data = {
    v: WORLD_SAVE_VERSION,
    w,
    h,
    t,
    l,
    m: world.getMoney(),
    d: world.getElapsedDays(),
    sf: world.getServiceFundingPerMille(),
    ms: world.getMilestone(),
    o: x > 0 || y > 0 ? [x, y] : undefined,
    tx: tx.some((rate) => rate !== 'normal') ? tx : undefined,
    rl: world.getRails().count() > 0 ? world.getRails().cells() : undefined,
    bs: world.getBusStops().count() > 0 ? world.getBusStops().cells() : undefined,
    se: world.getEntrances().count() > 0 ? world.getEntrances().cells() : undefined,
    b,
    s,
    terrain: world.getTerrain().toJSON(),
  };
  return JSON.stringify(data);
}

interface WorldSaveData {
  v: number;
  w: number;
  h: number;
  t: TileType[];
  l: number[];
  m: number;
  d: number;
  sf: number; // service-funding per-mille, integer 0..1000 (see serviceFunding.ts)
  ms: number; // highest milestone reached, index into MILESTONES (see milestones.ts)
  o?: unknown; // the tile where the city began, [x, y]; absent at 0, 0
  tx?: unknown; // [tax rate in force, tax rate chosen for next month] (see taxes.ts); absent when both are normal
  rl?: unknown; // cell indices (y * w + x) of the tiles with a track, ascending; absent without any
  bs?: unknown; // the same of the tiles with a bus stop
  se?: unknown; // the same of the tiles with a subway entrance
  b: unknown[];
  s: unknown[];
  terrain: unknown;
}

/**
 * Validate the `b[]` array against the staged tile array and stage Building objects.
 * Returns the staged Building[] on success, or null on any validation failure.
 * Mutates `occupiedIndices` in place with the indices of all validated footprint cells.
 * Pure validation: no world mutation. Callers must run the elevation-coherence check
 * separately against the staged footprints.
 */
function validateBuildingsArray(
  data: WorldSaveData,
  w: number,
  h: number,
  occupiedIndices: Set<number>,
): Building[] | null {
  if (!Array.isArray(data.b)) return null;

  const seenIds = new Set<number>();
  const staging: Building[] = [];

  for (const entry of data.b) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const e = entry as BuildingSaveEntry;

    if (!Number.isInteger(e.id) || e.id < 0) return null;
    if (seenIds.has(e.id)) return null;
    seenIds.add(e.id);

    if (typeof e.type !== 'string' || !isBuildingType(e.type)) return null;
    if (!Number.isInteger(e.lvl) || e.lvl < 0 || e.lvl > ZONE_MAX_LEVEL) return null;
    if (!Number.isInteger(e.den) || (e.den !== 0 && e.den !== 1 && e.den !== 2)) return null;
    if (!Number.isInteger(e.age) || e.age < 0) return null;
    if (e.f !== 'N' && e.f !== 'S' && e.f !== 'E' && e.f !== 'W') return null;
    if (typeof e.ab !== 'boolean') return null;
    if (!Array.isArray(e.foot) || e.foot.length === 0) return null;

    const footprintIndices = new Set<number>();
    const footprint: { x: number; y: number }[] = [];
    for (const coord of e.foot) {
      if (!Array.isArray(coord) || coord.length < 2) return null;
      const cx = coord[0];
      const cy = coord[1];
      if (!Number.isInteger(cx) || !Number.isInteger(cy)) return null;
      if (cx < 0 || cx >= w || cy < 0 || cy >= h) return null;
      const idx = cy * w + cx;
      if (footprintIndices.has(idx)) return null;
      footprintIndices.add(idx);
      footprint.push({ x: cx, y: cy });
    }

    if (!Array.isArray(e.anc) || e.anc.length < 2) return null;
    const ax = e.anc[0];
    const ay = e.anc[1];
    if (!Number.isInteger(ax) || !Number.isInteger(ay)) return null;
    const ancInFootprint = footprint.some((c) => c.x === ax && c.y === ay);
    if (!ancInFootprint) return null;

    // Footprint must be a canonical NW-anchored rectangle, W and H in {1..4}.
    if (!isCanonicalFootprintRect(footprint, { x: ax, y: ay })) return null;

    const expectedTileType = tileTypeFromBuildingType(e.type);
    for (const c of footprint) {
      const tileType = data.t[c.y * w + c.x];
      if (tileType !== expectedTileType) return null;
    }

    for (const idx of footprintIndices) {
      if (occupiedIndices.has(idx)) return null;
      occupiedIndices.add(idx);
    }

    const lot = lotBboxOf(footprint);

    // High on a lot one tile wide cannot grow; in this version only a damaged save has it. High on
    // any other lot loads as it is, also where `landAllowance` no longer lets it grow: older cities
    // have it. Rejected rather than clamped: clamping would silently rewrite the save's data, the
    // exact transitional arm CLAUDE.md forbids.
    if (isImpossible(e.den, lot, e.f)) return null;

    if (!Array.isArray(e.sr) || e.sr.length !== 4) return null;
    const [srx, sry, srw, srh] = e.sr;
    if (!Number.isInteger(srx) || srx < 0) return null;
    if (!Number.isInteger(sry) || sry < 0) return null;
    if (!Number.isInteger(srw) || srw < 0) return null;
    if (!Number.isInteger(srh) || srh < 0) return null;
    const sr: Rect = { x: srx, y: sry, w: srw, h: srh };
    if (!isStructureRectInLot(sr, lot, e.f)) return null;

    staging.push({
      id: e.id,
      type: e.type,
      footprint,
      anchor: { x: ax, y: ay },
      level: e.lvl,
      density: e.den as 0 | 1 | 2,
      age: e.age,
      abandoned: e.ab,
      frontage: e.f,
      structureRect: sr,
    });
  }

  return staging;
}

/**
 * Validate the `s[]` array against the staged tile array and stage Structure objects.
 * Returns the staged Structure[] on success, or null on any validation failure.
 * Mutates `occupiedIndices` in place with the indices of all validated footprint cells,
 * catching overlap with both buildings (already in the set) and other structures.
 */
function validateStructuresArray(
  data: WorldSaveData,
  w: number,
  h: number,
  occupiedIndices: Set<number>,
): Structure[] | null {
  if (!Array.isArray(data.s)) return null;

  const seenIds = new Set<number>();
  const staging: Structure[] = [];

  for (const entry of data.s) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const e = entry as StructureSaveEntry;

    if (!Number.isInteger(e.id) || e.id < 0) return null;
    if (seenIds.has(e.id)) return null;
    seenIds.add(e.id);

    if (typeof e.type !== 'string' || !isStructureType(e.type)) return null;

    if (!Array.isArray(e.foot) || e.foot.length === 0) return null;
    const footprintIndices = new Set<number>();
    const footprint: { x: number; y: number }[] = [];
    for (const coord of e.foot) {
      if (!Array.isArray(coord) || coord.length < 2) return null;
      const cx = coord[0];
      const cy = coord[1];
      if (!Number.isInteger(cx) || !Number.isInteger(cy)) return null;
      if (cx < 0 || cx >= w || cy < 0 || cy >= h) return null;
      const idx = cy * w + cx;
      if (footprintIndices.has(idx)) return null;
      footprintIndices.add(idx);
      footprint.push({ x: cx, y: cy });
    }

    if (!Array.isArray(e.anc) || e.anc.length < 2) return null;
    const ax = e.anc[0];
    const ay = e.anc[1];
    if (!Number.isInteger(ax) || !Number.isInteger(ay)) return null;
    if (!footprint.some((c) => c.x === ax && c.y === ay)) return null;

    // Footprint must be canonical NW-anchored rectangle AND exactly the size for this type.
    const { w: sw, h: sh } = structureFootprintSize(e.type);
    if (!isCanonicalFootprintRect(footprint, { x: ax, y: ay }, Math.max(sw, sh))) return null;
    const maxX = Math.max(...footprint.map((c) => c.x));
    const maxY = Math.max(...footprint.map((c) => c.y));
    if (maxX - ax + 1 !== sw || maxY - ay + 1 !== sh) return null;

    // Every footprint cell's tile must match the structure type (e.g. POWER_PLANT or WATER_TOWER).
    const expectedTile = structureTileType(e.type);
    for (const c of footprint) {
      if (data.t[c.y * w + c.x] !== expectedTile) return null;
    }

    // No overlap with buildings or prior structures.
    for (const idx of footprintIndices) {
      if (occupiedIndices.has(idx)) return null;
      occupiedIndices.add(idx);
    }

    const way = isHarbour(e.type) ? WAYS.find(({ x, y }) => Array.isArray(e.way) && e.way[0] === x && e.way[1] === y) : undefined;
    if (isHarbour(e.type) && !way) return null;

    staging.push({
      id: e.id,
      type: e.type,
      footprint,
      anchor: { x: ax, y: ay },
      ...(way && { way }),
    });
  }

  return staging;
}

const SIDES: readonly number[] = Object.values(MAP_SIZES);

/** The city of a save, on a map as large as its own; null for a save that is damaged or of another size than the game has. */
export function worldOfSave(json: string): World | null {
  const data = parseSave(json);
  if (data === null || !SIDES.includes(data.w) || !SIDES.includes(data.h)) return null;
  const world = new World(data.w, data.h, { regenerate: false });
  return fillWorld(world, data) ? world : null;
}

/**
 * Apply a serialized v21 world envelope onto an existing World instance.
 * @returns true if the full world state was committed; false (without mutating) on any failure.
 */
export function deserializeWorldInto(world: World, json: string): boolean {
  const data = parseSave(json);
  return data !== null && fillWorld(world, data);
}

function parseSave(json: string): WorldSaveData | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  // Shape-guard: must be a non-null, non-array object with a numeric v.
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    typeof (parsed as { v?: unknown }).v !== 'number'
  ) {
    return null;
  }

  const data = parsed as WorldSaveData;

  if (data.v !== WORLD_SAVE_VERSION) return null;

  // The game had hydro dams for a day. A city with one still opens, with open water in its place.
  if (Array.isArray(data.t) && Array.isArray(data.s)) {
    data.t = data.t.map((type) => ((type as string) === 'hydro_dam' ? TileType.GRASS : type));
    data.s = data.s.filter((structure) => (structure as { type?: unknown } | null)?.type !== 'hydro_dam');
  }
  return data;
}

/**
 * Ordering: dims → m/d/sf/ms → t[] → l[] → b[] → s[] → orphan-check → terrain → coherence → commit.
 * Full staging-then-commit: every invariant is checked before any world mutation.
 */
function fillWorld(world: World, data: WorldSaveData): boolean {
  // Dims must match the target world.
  const map = world.getMap();
  const w = map.getWidth();
  const h = map.getHeight();
  if (data.w !== w || data.h !== h) return false;

  // Money + day: both required, whole non-negative integers.
  if (!Number.isInteger(data.m) || data.m < 0) return false;
  if (!Number.isInteger(data.d) || data.d < 0) return false;
  // Service-funding ratio: required integer per-mille in [0, 1000] (isValidFundingPerMille).
  if (!isValidFundingPerMille(data.sf)) return false;
  if (!isValidMilestone(data.ms)) return false;

  // t[]: required array of length w*h with every entry in the current TileType enum.
  const size = w * h;
  if (
    !Array.isArray(data.t) ||
    data.t.length !== size ||
    !data.t.every((type) => VALID_TILE_TYPES.has(type))
  ) {
    return false;
  }

  // l[]: required array; non-zone tiles must be 0, zone tiles in [0, ZONE_MAX_LEVEL].
  if (!Array.isArray(data.l) || data.l.length !== size) return false;
  for (let i = 0; i < size; i++) {
    const lvl = data.l[i];
    const typ = data.t[i];
    if (!Number.isInteger(lvl)) return false;
    if (isZoneType(typ)) {
      if (lvl < 0 || lvl > ZONE_MAX_LEVEL) return false;
    } else {
      if (lvl !== 0) return false;
    }
  }

  // Shared occupancy set: populated by both building and structure validators.
  const occupiedIndices = new Set<number>();

  // b[]: staged Building objects, fully validated.
  const stagingBuildings = validateBuildingsArray(data, w, h, occupiedIndices);
  if (stagingBuildings === null) return false;

  // s[]: staged Structure objects, fully validated (shares occupiedIndices with buildings).
  const stagingStructures = validateStructuresArray(data, w, h, occupiedIndices);
  if (stagingStructures === null) return false;

  // Orphan-structure-tile check: every structure tile type (POWER_PLANT, WATER_TOWER,
  // POLICE_STATION, FIRE_STATION, HOSPITAL, SCHOOL, PARK, CENTRAL_STATION — see STRUCTURE_TILE_TYPES) in t[] must be covered by a staged structure;
  // an uncovered cell is a coherence violation.
  for (let i = 0; i < size; i++) {
    if (STRUCTURE_TILE_TYPES.has(data.t[i]) && !occupiedIndices.has(i)) return false;
  }

  // terrain: native v8 DTO parsed directly.
  let candidateTerrain: Terrain;
  try {
    candidateTerrain = Terrain.fromData(data.terrain);
  } catch {
    return false;
  }
  if (candidateTerrain.getWidth() !== w || candidateTerrain.getHeight() !== h) return false;

  // Coherence: water cells must be GRASS and uncovered; ROAD/zone cells must be
  // coplanar (single plane) above sea level; building-footprint cells must additionally
  // be strict-flat (mirrors World.tick spawn — building visuals are not tilted-ready).
  const footprintIndices = new Set<number>();
  for (const building of stagingBuildings) {
    for (const c of building.footprint) {
      footprintIndices.add(c.y * w + c.x);
    }
  }
  for (const structure of stagingStructures) {
    for (const c of structure.footprint) {
      footprintIndices.add(c.y * w + c.x);
    }
  }
  const isWater = (cx: number, cy: number) =>
    candidateTerrain.getTileMinCornerHeight(cx, cy) <= SEA_LEVEL;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (candidateTerrain.getTileMinCornerHeight(x, y) <= SEA_LEVEL) {
        // A road over water is a bridge.
        if (data.t[i] !== TileType.GRASS && data.t[i] !== TileType.ROAD) return false;
        if (footprintIndices.has(i)) return false;
      }
      if (data.t[i] === TileType.ROAD && !candidateTerrain.canBuildRoadAt(x, y)) return false;
      if (isZoneType(data.t[i]) && !candidateTerrain.isCoplanarTile(x, y, isWater)) return false;
      if (footprintIndices.has(i) && !candidateTerrain.isFlatTile(x, y, isWater)) {
        return false;
      }
    }
  }

  // Defensive: for canonical rectangles (validated separately), per-cell isFlatTile already implies same renderHeight in vertex-smooth mode. This check guards (1) legacy non-canonical footprints in the existing arm, and (2) future terrain modes that may decouple per-cell flatness from cross-cell height equality.
  for (const b of stagingBuildings) {
    const expectedH = candidateTerrain.getRenderHeight(b.anchor.x, b.anchor.y);
    for (const c of b.footprint) {
      if (candidateTerrain.getRenderHeight(c.x, c.y) !== expectedH) return false;
    }
  }

  // Per-structure terrain check: use isFlatArea (not per-cell isFlatTile) so that
  // four individually-flat cells that don't share vertex heights are also rejected.
  // structureFootprintSize is the single source of truth — covers both power_plant and water_tower.
  for (const structure of stagingStructures) {
    const { w: sw, h: sh } = structureFootprintSize(structure.type);
    if (!candidateTerrain.isFlatArea(structure.anchor.x, structure.anchor.y, sw, sh, isWater)) {
      return false;
    }
    if (isHarbour(structure.type) && quayOf(structure).some(({ x, y }) => x < 0 || y < 0 || x >= w || y >= h || !isWater(x, y))) return false;
  }

  // All validation passed — commit. regenerate: false so procedural terrain does not
  // overwrite the hydrated data we are about to install.
  world.reset({ regenerate: false });

  for (let i = 0; i < size; i++) {
    const x = i % w;
    const y = Math.floor(i / w);
    // Not data.l[i]: in play a zone tile stays at level 0 whatever stands on it, and only the building has a level.
    // The field stays in the save because a tab with an older version of the game still asks for it.
    map.setTile(x, y, createTile(x, y, data.t[i]));
  }

  const buildings = map.getBuildings();
  let maxId = -1;
  for (const building of stagingBuildings) {
    buildings.addExistingBuilding(building);
    if (building.id > maxId) maxId = building.id;
  }
  if (maxId >= 0) buildings.setNextIdFloor(maxId);

  const structureMap = world.getStructureMap();
  let maxStructureId = -1;
  for (const structure of stagingStructures) {
    structureMap.addExistingStructure(structure);
    if (structure.id > maxStructureId) maxStructureId = structure.id;
  }
  if (maxStructureId >= 0) structureMap.setNextIdFloor(maxStructureId);

  world.installTerrain(candidateTerrain);

  world.setMoney(data.m);
  world.setElapsedDays(data.d);
  world.setServiceFundingPerMille(data.sf);
  // Exactly as stored, never raised from the loaded population: a tier is only earned in play.
  world.setMilestone(data.ms);
  // Damaged, it changes only looks and whose turn it is, and is no reason to refuse a city either.
  if (Array.isArray(data.o) && data.o.length === 2 && data.o.every(Number.isInteger) && map.getTile(data.o[0], data.o[1])) world.setOrigin({ x: data.o[0], y: data.o[1] });
  // Anything else stays Normal, as the reset above left it: no other data depends on it, so it is no reason to refuse a city.
  if (Array.isArray(data.tx) && data.tx.length === 2 && data.tx.every(isTaxRate)) world.setTaxRates(data.tx[0], data.tx[1]);
  // A cell that can carry no track is left out for the same reason. Last, because it is judged by the tiles set above.
  const isCell = (cell: unknown): cell is number => Number.isInteger(cell) && (cell as number) >= 0 && (cell as number) < size;
  if (Array.isArray(data.rl)) {
    const rails = world.getRails();
    for (const cell of data.rl.filter(isCell)) {
      const x = cell % w;
      const y = Math.floor(cell / w);
      if (canCarryTrack(data.t[cell]) && !wouldBranch(rails, x, y)) rails.set(x, y, true);
    }
  }
  // The stops first: a tile has one or an entrance, never both.
  for (const [cells, layer] of [[data.bs, world.getBusStops()], [data.se, world.getEntrances()]] as const) {
    if (!Array.isArray(cells)) continue;
    for (const cell of cells.filter(isCell)) {
      const x = cell % w;
      const y = Math.floor(cell / w);
      if (canCarryStop(map, isWater, x, y) && !world.getBusStops().has(x, y)) layer.set(x, y, true);
    }
  }

  // Land value and service coverage are not persisted — mark dirty so the first tick after load recomputes.
  // Demand is dirtied via the markLaborDirty() cascade below.
  // The funding ratio IS persisted and is restored above, so a save taken mid-freeze stays
  // frozen on the first growth pass after load until the next fully-paid monthly settlement.
  world.markLandValueDirty();
  world.markPowerDirty();
  // Drain power dirty here so the first render frame after load never sees a stale snapshot.
  world.recomputePowerIfDirty();
  world.markWaterDirty();
  // Drain water dirty here so the first render frame after load never sees a stale snapshot.
  world.recomputeWaterIfDirty();
  world.markServiceDirty();
  // Drain service coverage dirty here so the first frame/gate after load never reads a stale snapshot.
  world.recomputeServiceIfDirty();
  world.markFireDirty();
  // Drain fire coverage dirty here so the first frame/gate after load never reads a stale snapshot.
  world.recomputeFireIfDirty();
  world.markHospitalDirty();
  // Drain hospital coverage dirty here so the first frame/gate after load never reads a stale snapshot.
  world.recomputeHospitalIfDirty();
  world.markSchoolDirty();
  // Drain school coverage dirty here so the first frame/gate after load never reads a stale snapshot.
  world.recomputeSchoolIfDirty();
  // Traffic is mark-only on deserialization — getTrafficMap() drains on read.
  world.markTrafficDirty();
  // Labor is mark-only on deserialization — getLaborMarket()/recomputeTraffic() drain on read.
  world.markLaborDirty();

  return true;
}

import type { World } from './World';
import type { Building, BuildingMap, BuildingType } from './Building';
import type { GameMap } from './Map';
import type { Terrain, VertexWrite } from './Terrain';
import { TileType } from './Tile';
import type { Frontage, Rect } from './buildingFootprint';
import { contains, exactUnion, lotBboxOf } from './buildingFootprint';
import { isGiantSize, landValueNeeded, placeNumber } from './growthConstants';
import { padHeight, padOfBuilding, standsOnPad } from './lotGround';

/** What decides where lots come: the city itself, or what a plan would make of it (plannedLand). */
export interface GrowthLand extends Pick<World, 'getOrigin'> {
  getMap(): Pick<GameMap, 'getWidth' | 'getHeight'> & {
    getTile(x: number, y: number): { readonly type: TileType } | null;
    getBuildings(): Pick<BuildingMap, 'getBuildingAt'>;
  };
  getTerrain(): Pick<Terrain, 'getVertexHeight'>;
}

/** The city with other uses on some tiles, by `y * width + x`, where nothing stands then, and with some corners moved. */
export function plannedLand(world: World, uses: ReadonlyMap<number, TileType>, ground: readonly VertexWrite[] = []): GrowthLand {
  const map = world.getMap(), terrain = world.getTerrain(), width = map.getWidth();
  const heights = new Map(ground.map(({ vx, vy, height }) => [vy * (width + 1) + vx, height]));
  const buildings: Pick<BuildingMap, 'getBuildingAt'> = { getBuildingAt: (x, y) => (uses.has(y * width + x) ? null : map.getBuildings().getBuildingAt(x, y)) };
  const planned: ReturnType<GrowthLand['getMap']> = {
    getWidth: () => width,
    getHeight: () => map.getHeight(),
    getTile(x, y) {
      const tile = map.getTile(x, y), type = tile && uses.get(y * width + x);
      return type ? { type } : tile;
    },
    getBuildings: () => buildings,
  };
  const shaped = { getVertexHeight: (vx: number, vy: number) => heights.get(vy * (width + 1) + vx) ?? terrain.getVertexHeight(vx, vy) };
  return { getOrigin: () => world.getOrigin(), getMap: () => planned, getTerrain: () => shaped };
}

/** The heights of the ground, as lotGround asks for them. */
export const heightsOf = (world: GrowthLand) => (vx: number, vy: number): number => world.getTerrain().getVertexHeight(vx, vy);

/**
 * Whether a new lot that begins at the street on `side`, `steps` tiles on from (x, y), would find ground for its pad there and on
 * all tiles up to (x, y). It asks for the ground alone, not for what is zoned or stands there.
 */
export function standsFromStreet(x: number, y: number, side: Frontage, steps: number, world: GrowthLand): boolean {
  const heightAt = heightsOf(world);
  const { dx, dy } = DIRECTIONS.find((one) => one.side === side)!;
  const pad = padHeight({ x: x + dx * steps, y: y + dy * steps, w: 1, h: 1 }, side, heightAt);
  for (let i = 0; i <= steps; i++) if (!standsOnPad(x + dx * i, y + dy * i, pad, heightAt)) return false;
  return true;
}

export function depthAxisFromFrontage(frontage: Frontage): { dx: number; dy: number } {
  switch (frontage) {
    case 'N': return { dx: 0, dy: 1 };
    case 'S': return { dx: 0, dy: -1 };
    case 'W': return { dx: 1, dy: 0 };
    case 'E': return { dx: -1, dy: 0 };
  }
}

/**
 * The side of the nearest street within `within` tiles, in the order of DIRECTIONS at each distance. Of two right beside it the
 * higher one counts, or the pavement of that one would run past the eaves of a house that stands by the lower.
 */
export function pickSeedFrontage({ x, y }: { x: number; y: number }, world: GrowthLand, within = LOT_MAX_DEPTH): Frontage | null {
  const map = world.getMap(), heightAt = heightsOf(world);
  const streetsAt = (k: number) => DIRECTIONS.filter(({ dx, dy }) => map.getTile(x + dx * k, y + dy * k)?.type === TileType.ROAD).map(({ side }) => side);
  const padFrom = (side: Frontage) => padHeight({ x, y, w: 1, h: 1 }, side, heightAt);
  const [beside] = streetsAt(1).filter((side) => standsFromStreet(x, y, side, 0, world)).sort((a, b) => padFrom(b) - padFrom(a));
  if (beside !== undefined) return beside;
  for (let k = 2; k <= within; k++) {
    const [street] = streetsAt(k);
    if (street !== undefined) return street;
  }
  return null;
}

/** Whether a lot can begin on this tile: it lies beside a street, and its ground is near enough to the height of that street. */
export const canStartLot = (at: { x: number; y: number }, world: GrowthLand): boolean => pickSeedFrontage(at, world, 1) !== null;

export function countRoadsOnFace(rect: Rect, frontage: Frontage, world: GrowthLand): number {
  const map = world.getMap();
  let count = 0;
  switch (frontage) {
    case 'N':
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const t = map.getTile(x, rect.y - 1);
        if (t !== null && t.type === TileType.ROAD) count++;
      }
      break;
    case 'S':
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const t = map.getTile(x, rect.y + rect.h);
        if (t !== null && t.type === TileType.ROAD) count++;
      }
      break;
    case 'W':
      for (let y = rect.y; y < rect.y + rect.h; y++) {
        const t = map.getTile(rect.x - 1, y);
        if (t !== null && t.type === TileType.ROAD) count++;
      }
      break;
    case 'E':
      for (let y = rect.y; y < rect.y + rect.h; y++) {
        const t = map.getTile(rect.x + rect.w, y);
        if (t !== null && t.type === TileType.ROAD) count++;
      }
      break;
  }
  return count;
}

/** Tiles from the street to the end of the deepest lot. */
export const LOT_MAX_DEPTH = 4;

export const DIRECTIONS = [
  { side: 'S', dx: 0, dy: 1 },
  { side: 'E', dx: 1, dy: 0 },
  { side: 'W', dx: -1, dy: 0 },
  { side: 'N', dx: 0, dy: -1 },
] as const;

/**
 * Whether land equally far from two streets belongs to the one along x (north or south of it): the longer side of its
 * zone wins, on a square a coin that is the same for the whole block.
 */
function streetAlongX(x: number, y: number, type: TileType, world: GrowthLand): boolean {
  const map = world.getMap();
  const run = (dx: number, dy: number) => {
    let n = 0;
    while (map.getTile(x + dx * (n + 1), y + dy * (n + 1))?.type === type) n++;
    return n;
  };
  const [w, e, n, s] = [run(-1, 0), run(1, 0), run(0, -1), run(0, 1)];
  if (w + e !== n + s) return w + e > n + s;
  const origin = world.getOrigin();
  return (placeNumber(x - w - origin.x, y - n - origin.y) >>> 16) % 2 === 0;
}

/**
 * Whether land with `steps` tiles between it and the street at its `own` side belongs to the lots of another street: a
 * nearer one, or one round the corner that is as near and has the longer side. Only over ground that a lot from there
 * could cross.
 */
function belongsToAnotherStreet(x: number, y: number, steps: number, own: Frontage, type: TileType, world: GrowthLand): boolean {
  const map = world.getMap();
  const heightAt = heightsOf(world);
  const isGround = (cx: number, cy: number, pad: number) => map.getTile(cx, cy)?.type === type && standsOnPad(cx, cy, pad, heightAt);
  // Its lot takes only whole rows. Yards of others do not stop it here, or who has this land would depend on who has it now.
  const canTake = (building: Building) => {
    const pad = padOfBuilding(building, heightAt);
    return footprintCells(lotBboxOf([{ x, y }, ...footprintCells(building.structureRect)])).every((cell) => {
      const there = map.getBuildings().getBuildingAt(cell.x, cell.y);
      return there === building || (isGround(cell.x, cell.y, pad) && (there === null || !contains(there.structureRect, cell)));
    });
  };
  const isAlongX = (side: Frontage) => side === 'N' || side === 'S';
  return DIRECTIONS.some(({ side, dx, dy }) => {
    if (side === own) return false;
    for (let step = 1; step <= steps + 1; step++) {
      const [cx, cy] = [x + dx * step, y + dy * step];
      const there = map.getTile(cx, cy)?.type;
      if (there === TileType.ROAD) {
        if (!standsFromStreet(x, y, side, step - 1, world)) return false;
        return step <= steps || (isAlongX(side) !== isAlongX(own) && streetAlongX(x, y, type, world) === isAlongX(side));
      }
      if (there !== type) return false;
      const building = map.getBuildings().getBuildingAt(cx, cy);
      if (building !== null && (building.frontage !== side || !canTake(building))) return false; // it will never take this land
    }
    return false;
  });
}

/**
 * The lot of a building: the ground it stands on (`built`) and the land straight behind it, up to LOT_MAX_DEPTH tiles
 * from the street, as far as it is free or its own already, stands on its pad, is of the same zone and not the land of another street.
 * A giant takes no free land: 4 tiles wide, it would grow to 4 by 4.
 */
export function lotOf(built: Rect, frontage: Frontage, type: TileType, world: GrowthLand, ownId: number | null = null): Rect {
  const map = world.getMap();
  const heightAt = heightsOf(world);
  const { dx, dy } = depthAxisFromFrontage(frontage);
  const pad = padHeight(built, frontage, heightAt);
  const unowned = isGiantSize(built) ? null : ownId;
  const free = (x: number, y: number, steps: number) =>
    map.getTile(x, y)?.type === type &&
    (map.getBuildings().getBuildingAt(x, y)?.id ?? unowned) === ownId &&
    standsOnPad(x, y, pad, heightAt) &&
    !belongsToAnotherStreet(x, y, steps, frontage, type, world);
  let lot = built;
  for (let depth = structureDepth(built, frontage); depth < LOT_MAX_DEPTH; depth++) {
    const row: Rect = {
      x: dx < 0 ? lot.x - 1 : dx > 0 ? lot.x + lot.w : lot.x,
      y: dy < 0 ? lot.y - 1 : dy > 0 ? lot.y + lot.h : lot.y,
      w: dx === 0 ? lot.w : 1,
      h: dy === 0 ? lot.h : 1,
    };
    if (!footprintCells(row).every(({ x, y }) => free(x, y, depth))) break;
    lot = exactUnion(lot, row)!;
  }
  return lot;
}

/** The lot of a new building beside the road on its `frontage` side. */
export function greedyDepthLot(
  seed: { x: number; y: number },
  frontage: Frontage,
  seedTileType: TileType,
  world: GrowthLand,
): Rect | null {
  const built: Rect = { ...seed, w: 1, h: 1 };
  if (!validateFootprintRect(built, seedTileType, world, frontage)) return null;
  // Chosen-frontage validation: the chosen frontage face must actually touch a road.
  if (countRoadsOnFace(built, frontage, world) === 0) return null;
  return lotOf(built, frontage, seedTileType, world);
}

/**
 * Classify why an empty zone tile is not spawning, for the player-facing empty-zone cue. Walks the
 * same road-fronting lot COVERAGE the spawner uses (contiguous same-type cells within
 * LOT_MAX_DEPTH that no other street takes), looking for a frontage seed — a cell whose next cell is
 * a road — whose lot would cover `seed`. `isPowered(x,y)` is injected
 * (the overlay passes the PowerMap) and is consulted on the FRONTAGE SEED, not on `seed` itself:
 * World.tick checks power on the seed it spawns from, then the lot absorbs deeper
 * cells, so an interior cell needs no power of its own. Returns:
 *   'road'  — no road-fronting lot can reach the tile (build/extend a road),
 *   'power' — a lot reaches it but NO covering frontage seed is powered (connect power),
 *   'slope' — a street is near, but the ground here or on the way is too far above or below the pad of its lot,
 *   null    — a powered frontage seed will spawn a covering lot (or only demand blocks it) → no cue.
 * A tile with no road access reports 'road' even when unpowered, since power can't reach a cell with no adjacent road anyway.
 * Of several streets the one that a lot could come from counts most.
 *
 * Why coverage, not a per-tile test: a road-on-own-face test is too STRICT (interior cells of a
 * deep lot have no road/power on their own face yet are covered by the frontage seed), while a
 * road-within-4 test (pickSeedFrontage) is too LOOSE (it ignores zone-type contiguity, so a road
 * across unzoned land would falsely suppress the cue). A building in the run ends it, but one that
 * faces this street takes the land behind it at the next growth pass, so that land has no cue either.
 */
export function classifyEmptyZoneSpawnBlock(
  seed: { x: number; y: number },
  world: GrowthLand,
  isPowered: (x: number, y: number) => boolean,
): 'road' | 'power' | 'slope' | null {
  const map = world.getMap();
  const buildings = map.getBuildings();
  const seedTile = map.getTile(seed.x, seed.y);
  if (seedTile === null) return null;
  const seedType = seedTile.type;
  if (buildings.getBuildingAt(seed.x, seed.y) !== null) return null; // occupied — not an empty zone

  const heightAt = heightsOf(world);
  let roadReachable = false, tooSteep = false;
  // `seed` sits at depth `step` behind a frontage cell; the road is one cell beyond that cell.
  for (const { side, dx, dy } of DIRECTIONS) {
    for (let step = 0; step < LOT_MAX_DEPTH; step++) {
      const cx = seed.x + dx * step;
      const cy = seed.y + dy * step;
      if (step > 0) {
        const t = map.getTile(cx, cy);
        if (t === null || t.type !== seedType) break; // contiguity broken before any road frontage
        const there = buildings.getBuildingAt(cx, cy);
        if (there !== null) {
          if (there.frontage === side) {
            if (contains(lotOf(there.structureRect, side, seedType, world, there.id), seed)) return null;
            tooSteep ||= !standsOnPad(seed.x, seed.y, padOfBuilding(there, heightAt), heightAt);
          }
          break;
        }
      }
      const road = map.getTile(cx + dx, cy + dy);
      if (road !== null && road.type === TileType.ROAD) {
        if (!standsFromStreet(seed.x, seed.y, side, step, world)) {
          tooSteep = true;
          break;
        }
        if (pickSeedFrontage({ x: cx, y: cy }, world, 1) !== side) break; // a lot here faces another street
        // Another street's lots take it, or land on the way to it, and then it stays empty behind them.
        if (step > 0) {
          const lot = greedyDepthLot({ x: cx, y: cy }, side, seedType, world);
          if (lot === null || !contains(lot, seed)) break;
        }
        // (cx,cy) is a frontage seed whose lot covers `seed`. If it's powered, a building spawns
        // there and covers `seed` → no cue. Otherwise this approach is power-blocked; another
        // direction may still have a powered seed, so keep looking.
        if (isPowered(cx, cy)) return null;
        roadReachable = true;
        break; // deeper cells are past the road; this direction's frontage seed is unpowered
      }
    }
  }
  return roadReachable ? 'power' : tooSteep ? 'slope' : 'road';
}

export function initialStructureRect(lot: Rect, frontage: Frontage): Rect {
  switch (frontage) {
    case 'N': return { x: lot.x, y: lot.y, w: lot.w, h: 1 };
    case 'S': return { x: lot.x, y: lot.y + lot.h - 1, w: lot.w, h: 1 };
    case 'W': return { x: lot.x, y: lot.y, w: 1, h: lot.h };
    case 'E': return { x: lot.x + lot.w - 1, y: lot.y, w: 1, h: lot.h };
  }
}

export function structureRectFillsLotDepth(sr: Rect, lot: Rect, frontage: Frontage): boolean {
  if (frontage === 'N' || frontage === 'S') return sr.h === lot.h;
  return sr.w === lot.w;
}

/**
 * Depth of the structure along the lot's depth axis — the axis isStructureRectInLot does NOT
 * pin (N/S pin sr.w to the lot width, so depth is sr.h; W/E pin sr.h, so depth is sr.w).
 */
export function structureDepth(sr: Rect, frontage: Frontage): number {
  return (frontage === 'N' || frontage === 'S') ? sr.h : sr.w;
}

/**
 * Width of the lot along its frontage axis (parallel to the road).
 * Exported so that landAllowance and inspectTile use the same width measure as
 * structureDepthCap.
 */
export function lotWidthAlongFrontage(lot: Rect, frontage: Frontage): number {
  return (frontage === 'N' || frontage === 'S') ? lot.w : lot.h;
}

/**
 * A building grows as deep as it is wide. One tile wide, it may take a second tile where it still keeps a garden or a
 * yard: only a long lot has that much land.
 */
function structureDepthCap(lot: Rect, frontage: Frontage): number {
  const width = lotWidthAlongFrontage(lot, frontage);
  return Math.max(width, Math.min(2, (lot.w * lot.h) / width - 1));
}

// A structure can grow further only when it has neither hit the depth cap
// nor saturated the lot's depth.
export function canExtendStructure(sr: Rect, lot: Rect, frontage: Frontage): boolean {
  if (structureRectFillsLotDepth(sr, lot, frontage)) return false;
  return structureDepth(sr, frontage) < structureDepthCap(lot, frontage);
}

export function extendStructureToward(structureRect: Rect, lot: Rect, frontage: Frontage): Rect | null {
  if (!canExtendStructure(structureRect, lot, frontage)) return null;
  const sr = structureRect;
  switch (frontage) {
    case 'N': return { x: sr.x, y: sr.y, w: sr.w, h: sr.h + 1 };
    case 'S': return { x: sr.x, y: sr.y - 1, w: sr.w, h: sr.h + 1 };
    case 'W': return { x: sr.x, y: sr.y, w: sr.w + 1, h: sr.h };
    case 'E': return { x: sr.x - 1, y: sr.y, w: sr.w + 1, h: sr.h };
  }
}

/**
 * Count road-adjacent perimeter cells per side (N, S, E, W).
 * "Road-adjacent" means the orthogonal neighbor outside the rect on that side
 * is a ROAD tile. Out-of-bounds counts as not a road.
 */
function countRoadsByFace(rect: Rect, world: GrowthLand): { N: number; S: number; E: number; W: number } {
  const map = world.getMap();
  let N = 0, S = 0, E = 0, W = 0;

  // N side: row y = rect.y-1, x from rect.x to rect.x+w-1
  for (let x = rect.x; x < rect.x + rect.w; x++) {
    const t = map.getTile(x, rect.y - 1);
    if (t !== null && t.type === TileType.ROAD) N++;
  }

  // S side: row y = rect.y+h, x from rect.x to rect.x+w-1
  for (let x = rect.x; x < rect.x + rect.w; x++) {
    const t = map.getTile(x, rect.y + rect.h);
    if (t !== null && t.type === TileType.ROAD) S++;
  }

  // W side: col x = rect.x-1, y from rect.y to rect.y+h-1
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    const t = map.getTile(rect.x - 1, y);
    if (t !== null && t.type === TileType.ROAD) W++;
  }

  // E side: col x = rect.x+w, y from rect.y to rect.y+h-1
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    const t = map.getTile(rect.x + rect.w, y);
    if (t !== null && t.type === TileType.ROAD) E++;
  }

  return { N, S, E, W };
}

/**
 * Returns the side with the most road-adjacent perimeter cells.
 * Tie-break: S > E > W > N. Returns null when no perimeter cell touches a road.
 */
export function pickFrontage(rect: Rect, world: GrowthLand): Frontage | null {
  const counts = countRoadsByFace(rect, world);
  const max = Math.max(counts.N, counts.S, counts.E, counts.W);
  if (max === 0) return null;

  // Tie-break order: S, E, W, N
  if (counts.S === max) return 'S';
  if (counts.E === max) return 'E';
  if (counts.W === max) return 'W';
  return 'N';
}

/**
 * Returns true iff the rect is a valid footprint candidate:
 * - w and h each in {1..4} (defense in depth)
 * - every cell in-bounds
 * - every cell's tile type matches seedTileType
 * - every cell unowned (no building)
 * - every cell stands on the pad of the rect (standsOnPad)
 * - at least one road-adjacent perimeter cell (pickFrontage non-null)
 */
export function validateFootprintRect(
  rect: Rect,
  seedTileType: TileType,
  world: GrowthLand,
  frontage: Frontage | null = pickFrontage(rect, world),
): boolean {
  if (frontage === null) return false;
  if (rect.w < 1 || rect.w > 4 || rect.h < 1 || rect.h > 4) return false;

  const map = world.getMap();
  const heightAt = heightsOf(world);
  const pad = padHeight(rect, frontage, heightAt);

  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const tile = map.getTile(x, y);
      if (tile === null) return false;
      if (tile.type !== seedTileType) return false;
      if (map.getBuildings().getBuildingAt(x, y) !== null) return false;
      if (!standsOnPad(x, y, pad, heightAt)) return false;
    }
  }

  return true;
}

/**
 * Returns true iff the building's stored frontage face still touches a road.
 * Use this for growth/merge gates — not the generic any-side check.
 */
export function hasFrontageRoadAccess(building: Building, world: GrowthLand): boolean {
  return countRoadsOnFace(lotBboxOf(building.footprint), building.frontage, world) > 0;
}

/**
 * Convenience wrapper: returns true iff the building's footprint has at least
 * one road-adjacent perimeter cell. Assumes a canonical footprint (Task 4 invariant).
 */
export function hasRoadAccess(building: Building, world: GrowthLand): boolean {
  let minX = building.footprint[0].x;
  let minY = building.footprint[0].y;
  let maxX = building.footprint[0].x;
  let maxY = building.footprint[0].y;

  for (const c of building.footprint) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }

  const rect: Rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  return pickFrontage(rect, world) !== null;
}

/**
 * Expand a rect to a cell list in row-major order (y-major, x-minor).
 */
export function footprintCells(rect: Rect): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      cells.push({ x, y });
    }
  }
  return cells;
}

/**
 * Returns true when a building's current level exceeds what the land value can
 * support — the condition that triggers abandonment/dilapidation.
 * Mirrors the landValueNeeded gate in World.tick's level-up branch: a building may level up
 * to L only when the land value reaches what L needs.
 * Level 1 is the floor: a level-1 building is never under-supported regardless of land value
 * (there is no "level 0" to fall back to for an existing building).
 *
 * The mirror is deliberately ONE-SIDED in its INPUT: World.tick's growth gates pass the land
 * value with its losses, its abandonment sweep passes the one before them. Why, and what that
 * buys, is documented once at the sweep in World.tick — do not restate it here. This function
 * is a pure threshold lookup over whatever value it is handed.
 */
export function isUnderSupported(type: BuildingType, level: number, landValue: number): boolean {
  return level > 1 && landValue < landValueNeeded(type, level);
}

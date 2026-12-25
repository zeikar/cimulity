import type { World } from './World';
import type { Building, BuildingType } from './Building';
import { TileType } from './Tile';
import type { Frontage, Rect } from './buildingFootprint';
import { contains, exactUnion, lotBboxOf } from './buildingFootprint';
import { landValueNeeded } from './growthConstants';

export function depthAxisFromFrontage(frontage: Frontage): { dx: number; dy: number } {
  switch (frontage) {
    case 'N': return { dx: 0, dy: 1 };
    case 'S': return { dx: 0, dy: -1 };
    case 'W': return { dx: 1, dy: 0 };
    case 'E': return { dx: -1, dy: 0 };
  }
}

export function pickSeedFrontage(seed: { x: number; y: number }, world: World): Frontage | null {
  const map = world.getMap();
  // Check distances 1..4, tie-break order S > E > W > N at each distance.
  const directions: Array<{ dir: Frontage; dx: number; dy: number }> = [
    { dir: 'S', dx: 0, dy: 1 },
    { dir: 'E', dx: 1, dy: 0 },
    { dir: 'W', dx: -1, dy: 0 },
    { dir: 'N', dx: 0, dy: -1 },
  ];
  for (let k = 1; k <= 4; k++) {
    for (const { dir, dx, dy } of directions) {
      const nx = seed.x + dx * k;
      const ny = seed.y + dy * k;
      const tile = map.getTile(nx, ny);
      if (tile !== null && tile.type === TileType.ROAD) return dir;
    }
  }
  return null;
}

export function countRoadsOnFace(rect: Rect, frontage: Frontage, world: World): number {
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

const DIRECTIONS = [
  { side: 'S', dx: 0, dy: 1 },
  { side: 'E', dx: 1, dy: 0 },
  { side: 'W', dx: -1, dy: 0 },
  { side: 'N', dx: 0, dy: -1 },
] as const;

/**
 * Whether land equally far from two streets belongs to the one along x (north or south of it): the longer side of its
 * zone wins, on a square a coin that is the same for the whole block.
 */
function streetAlongX(x: number, y: number, type: TileType, world: World): boolean {
  const map = world.getMap();
  const run = (dx: number, dy: number) => {
    let n = 0;
    while (map.getTile(x + dx * (n + 1), y + dy * (n + 1))?.type === type) n++;
    return n;
  };
  const [w, e, n, s] = [run(-1, 0), run(1, 0), run(0, -1), run(0, 1)];
  if (w + e !== n + s) return w + e > n + s;
  return (Math.imul(((x - w) * 73856093) ^ ((y - n) * 19349663), 2654435761) >>> 16) % 2 === 0;
}

/**
 * Whether land with `steps` tiles between it and the street at its `own` side belongs to the lots of another street: a
 * nearer one, or one round the corner that is as near and has the longer side. Only over ground that a lot from there
 * could cross.
 */
function belongsToAnotherStreet(x: number, y: number, steps: number, own: Frontage, type: TileType, world: World): boolean {
  const map = world.getMap();
  const terrain = world.getTerrain();
  const isWater = (cx: number, cy: number) => world.isWater(cx, cy);
  const height = terrain.getRenderHeight(x, y);
  const isGround = (cx: number, cy: number) =>
    map.getTile(cx, cy)?.type === type && terrain.getRenderHeight(cx, cy) === height && terrain.isFlatTile(cx, cy, isWater);
  // Its lot takes only whole rows. Yards of others do not stop it here, or who has this land would depend on who has it now.
  const canTake = (building: Building) =>
    footprintCells(lotBboxOf([{ x, y }, ...footprintCells(building.structureRect)])).every((cell) => {
      const there = map.getBuildings().getBuildingAt(cell.x, cell.y);
      return there === building || (isGround(cell.x, cell.y) && (there === null || !contains(there.structureRect, cell)));
    });
  const isAlongX = (side: Frontage) => side === 'N' || side === 'S';
  return DIRECTIONS.some(({ side, dx, dy }) => {
    if (side === own) return false;
    for (let step = 1; step <= steps + 1; step++) {
      const [cx, cy] = [x + dx * step, y + dy * step];
      if (map.getTile(cx, cy)?.type === TileType.ROAD) {
        return step <= steps || (isAlongX(side) !== isAlongX(own) && streetAlongX(x, y, type, world) === isAlongX(side));
      }
      if (!isGround(cx, cy)) return false;
      const there = map.getBuildings().getBuildingAt(cx, cy);
      if (there !== null && (there.frontage !== side || !canTake(there))) return false; // it will never take this land
    }
    return false;
  });
}

/**
 * The lot of a building: the ground it stands on (`built`) and the land straight behind it, up to LOT_MAX_DEPTH tiles
 * from the street, as far as it is free or its own already, flat, of the same zone and not the land of another street.
 */
export function lotOf(built: Rect, frontage: Frontage, type: TileType, world: World, ownId: number | null = null): Rect {
  const map = world.getMap();
  const terrain = world.getTerrain();
  const isWater = (x: number, y: number) => world.isWater(x, y);
  const { dx, dy } = depthAxisFromFrontage(frontage);
  const height = terrain.getRenderHeight(built.x, built.y);
  const free = (x: number, y: number, steps: number) =>
    map.getTile(x, y)?.type === type &&
    (map.getBuildings().getBuildingAt(x, y)?.id ?? ownId) === ownId &&
    terrain.getRenderHeight(x, y) === height &&
    terrain.isFlatTile(x, y, isWater) &&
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
  world: World,
): Rect | null {
  const built: Rect = { ...seed, w: 1, h: 1 };
  if (!validateFootprintRect(built, seedTileType, world)) return null;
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
 *   null    — a powered frontage seed will spawn a covering lot (or only terrain/demand blocks it,
 *             which roads/power can't fix) → no cue.
 * Priority is road > power: a tile with no road access reports 'road' even when unpowered, since
 * power can't reach a cell with no adjacent road anyway.
 *
 * Why coverage, not a per-tile test: a road-on-own-face test is too STRICT (interior cells of a
 * deep lot have no road/power on their own face yet are covered by the frontage seed), while a
 * road-within-4 test (pickSeedFrontage) is too LOOSE (it ignores zone-type contiguity, so a road
 * across unzoned land would falsely suppress the cue). A building in the run ends it, but one that
 * faces this street takes the land behind it at the next growth pass, so that land has no cue either.
 */
export function classifyEmptyZoneSpawnBlock(
  seed: { x: number; y: number },
  world: World,
  isPowered: (x: number, y: number) => boolean,
): 'road' | 'power' | null {
  const map = world.getMap();
  const buildings = map.getBuildings();
  const seedTile = map.getTile(seed.x, seed.y);
  if (seedTile === null) return null;
  const seedType = seedTile.type;
  if (buildings.getBuildingAt(seed.x, seed.y) !== null) return null; // occupied — not an empty zone

  let roadReachable = false;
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
          if (there.frontage === side && contains(lotOf(there.structureRect, side, seedType, world, there.id), seed)) return null;
          break;
        }
      }
      const road = map.getTile(cx + dx, cy + dy);
      if (road !== null && road.type === TileType.ROAD) {
        if (belongsToAnotherStreet(seed.x, seed.y, step, side, seedType, world)) break; // that street's lots take it
        // (cx,cy) is a frontage seed whose lot covers `seed`. If it's powered, a building spawns
        // there and covers `seed` → no cue. Otherwise this approach is power-blocked; another
        // direction may still have a powered seed, so keep looking.
        if (isPowered(cx, cy)) return null;
        roadReachable = true;
        break; // deeper cells are past the road; this direction's frontage seed is unpowered
      }
    }
  }
  return roadReachable ? 'power' : 'road';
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
 * Exported so inspectTile can report the same width measure maxDensityForLot
 * and structureDepthCap gate on.
 */
export function lotWidthAlongFrontage(lot: Rect, frontage: Frontage): number {
  return (frontage === 'N' || frontage === 'S') ? lot.w : lot.h;
}

/**
 * A building grows as deep as it is wide. One tile wide, it may take a second tile where it still keeps a garden or a
 * yard: only a long lot has that much land, and there neighbours often cannot join.
 */
function structureDepthCap(lot: Rect, frontage: Frontage): number {
  const width = lotWidthAlongFrontage(lot, frontage);
  return Math.max(width, Math.min(2, (lot.w * lot.h) / width - 1));
}

/**
 * Cap the density tier a lot can reach, keyed on the same frontage-axis
 * width as `structureDepthCap` so both lot-size limits share one measure.
 * A 1-wide (unmerged) lot stops at tier 1; only an assembled >=2-wide lot
 * reaches tier 2 — land assembly, not waiting, unlocks the top tier.
 */
export function maxDensityForLot(lot: Rect, frontage: Frontage): 1 | 2 {
  return lotWidthAlongFrontage(lot, frontage) >= 2 ? 2 : 1;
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
function countRoadsByFace(rect: Rect, world: World): { N: number; S: number; E: number; W: number } {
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
export function pickFrontage(rect: Rect, world: World): Frontage | null {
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
 * - every cell is flat (terrain.isFlatTile)
 * - every cell shares the same getRenderHeight as rect.x, rect.y
 * - at least one road-adjacent perimeter cell (pickFrontage non-null)
 */
export function validateFootprintRect(
  rect: Rect,
  seedTileType: TileType,
  world: World,
): boolean {
  if (rect.w < 1 || rect.w > 4 || rect.h < 1 || rect.h > 4) return false;

  const map = world.getMap();
  const terrain = world.getTerrain();
  const isWater = (x: number, y: number) => world.isWater(x, y);

  const anchorHeight = terrain.getRenderHeight(rect.x, rect.y);

  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const tile = map.getTile(x, y);
      if (tile === null) return false;
      if (tile.type !== seedTileType) return false;
      if (map.getBuildings().getBuildingAt(x, y) !== null) return false;
      if (!terrain.isFlatTile(x, y, isWater)) return false;
      if (terrain.getRenderHeight(x, y) !== anchorHeight) return false;
    }
  }

  return pickFrontage(rect, world) !== null;
}

/**
 * Returns true iff the building's stored frontage face still touches a road.
 * Use this for growth/merge gates — not the generic any-side check.
 */
export function hasFrontageRoadAccess(building: Building, world: World): boolean {
  return countRoadsOnFace(lotBboxOf(building.footprint), building.frontage, world) > 0;
}

/**
 * Convenience wrapper: returns true iff the building's footprint has at least
 * one road-adjacent perimeter cell. Assumes a canonical footprint (Task 4 invariant).
 */
export function hasRoadAccess(building: Building, world: World): boolean {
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

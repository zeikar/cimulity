import type { ActionPlan } from './CommandDispatcher';
import { workplaceLots } from '../core/LandValueMap';
import { canCarryStop } from '../core/buses';
import { reachOfBusStop, reachOfEntrance, reachOfStructure, reachOfWorkplaces, walkTo } from '../core/reach';
import type { Reach } from '../core/reach';
import { isHarbour, isStructureType } from '../core/StructureMap';
import type { Structure } from '../core/StructureMap';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { harbourSites, structureFootprint } from '../tools/ToolActions';
import type { TileCoord } from '../types/coordinates';

/**
 * What the building or zone of `plan` would reach, null for a tool that reaches nothing. Refused tiles
 * do not count, but a building that can stand nowhere here has a reach too: the player still looks for its place.
 * `ends` are the tiles where the drag began and where it is now; only for a track they say more than the plan.
 */
export function plannedReach(world: World, plan: ActionPlan, ends: readonly TileCoord[]): Reach | null {
  const { tool, preview } = plan;
  const map = world.getMap();
  if (tool === Tool.RAIL) return reachOfTrack(world, plan, ends);
  const cells = preview.pathTiles.filter(({ x, y }) => map.getTile(x, y));
  if (cells.length === 0) return null;
  if (tool === Tool.BUS_STOP || tool === Tool.SUBWAY) {
    if (plan.reason === 'stop' || !canCarryStop(map, (x, y) => world.isWater(x, y), cells[0].x, cells[0].y)) return null;
    return tool === Tool.SUBWAY ? reachOfEntrance(world, cells[0]) : reachOfBusStop(world, cells[0]);
  }
  const refused = new Set(preview.rejected);
  const allowed = cells.filter((cell) => !refused.has(cell));
  // Its places are few, so while it can stand here nowhere they are what is worth showing.
  if (isHarbour(tool) && plan.reason === 'shore') return { harms: false, gains: harbourSites(world, tool).flatMap((site) => structureFootprint(site, tool)), shared: [], buildings: new Set(), served: new Set() };
  if (isStructureType(tool)) {
    // The parks of a drag reach as one, like the tiles of a larger building.
    const footprint = allowed.length > 0 ? allowed : cells;
    return reachOfStructure(world, { id: -1, type: tool, footprint, anchor: footprint[0] });
  }
  if (tool !== Tool.ZONE_COMMERCIAL && tool !== Tool.ZONE_INDUSTRIAL) return null;
  const type = tool === Tool.ZONE_COMMERCIAL ? 'commercial' : 'industrial';
  const reach = reachOfWorkplaces(world, type, allowed.map(({ x, y }) => ({ x, y, w: 1, h: 1 })), workplaceLots(map, type));
  // Not the land for homes and the homes that make way for the zone.
  const index = ({ x, y }: TileCoord) => y * map.getWidth() + x;
  const zoned = new Set(allowed.map(index));
  const stays = (id: number | undefined) => id === undefined || !preview.affectedBuildingIds.has(id);
  const kept = (tile: TileCoord) => !zoned.has(index(tile)) && stays(map.getBuildings().getBuildingAt(tile.x, tile.y)?.id);
  const standing = (ids: ReadonlySet<number>) => new Set([...ids].filter(stays));
  return { ...reach, gains: reach.gains.filter(kept), shared: reach.shared.filter(kept), buildings: standing(reach.buildings), served: standing(reach.served) };
}

/** Round the stations that the track begins or ends at, or that the drag does while no track can be laid. */
function reachOfTrack(world: World, { tiles, preview: { pathTiles } }: ActionPlan, ends: readonly TileCoord[]): Reach | null {
  const structureAt = ({ x, y }: TileCoord) => world.getStructureMap().getStructureAt(x, y);
  // Without a way, `pathTiles` is the tile to blame, and a station beside that one has nothing to do with it.
  const open = tiles > 0 ? [pathTiles[0], pathTiles[pathTiles.length - 1]] : [];
  // The start counts unless it is the one to blame, or the line would come and go while a drag passes over houses.
  const [start] = ends;
  const isBlamed = tiles === 0 && pathTiles.some(({ x, y }) => x === start.x && y === start.y);
  if (!isBlamed && structureAt(start) === null) open.push(start);
  const beside = open.flatMap(({ x, y }) => [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]);
  const met = [...ends, ...beside].map(structureAt);
  const stations = [...new Set(met.filter((structure) => structure?.type === 'central_station'))] as Structure[];
  return stations.length === 0 ? null : walkTo(world, stations);
}

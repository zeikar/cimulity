import type { ActionPlan } from './CommandDispatcher';
import { workplaceLots } from '../core/LandValueMap';
import { reachOfStructure, reachOfWorkplaces } from '../core/reach';
import type { Reach } from '../core/reach';
import { isStructureType } from '../core/StructureMap';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import type { TileCoord } from '../types/coordinates';

/**
 * What the building or zone of `plan` would reach, null for a tool that reaches nothing. Refused tiles
 * do not count, but a building that can stand nowhere here has a reach too: the player still looks for its place.
 */
export function plannedReach(world: World, { tool, preview }: ActionPlan): Reach | null {
  const map = world.getMap();
  const cells = preview.pathTiles.filter(({ x, y }) => map.getTile(x, y));
  if (cells.length === 0) return null;
  const refused = new Set(preview.rejected);
  const allowed = cells.filter((cell) => !refused.has(cell));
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

import type { ActionPlan } from './CommandDispatcher';
import { workplaceLots } from '../core/LandValueMap';
import { reachOfStructures, reachOfWorkplaces } from '../core/reach';
import type { Reach } from '../core/reach';
import { isStructureType } from '../core/StructureMap';
import type { World } from '../core/World';
import { Tool } from '../tools/Tool';
import type { TileCoord } from '../types/coordinates';

/**
 * What the building or zone of `plan` would reach, null for a tool that reaches nothing. A building
 * refused where it is has a reach too: the player still looks for its place. A zone skips refused tiles.
 */
export function plannedReach(world: World, { tool, preview }: ActionPlan): Reach | null {
  const map = world.getMap();
  const cells = preview.pathTiles.filter(({ x, y }) => map.getTile(x, y));
  if (cells.length === 0) return null;
  if (isStructureType(tool)) {
    // Only parks are placed several at a time, and each stands on one tile.
    const footprints = tool === Tool.PARK ? cells.map((cell) => [cell]) : [cells];
    return reachOfStructures(world, footprints.map((footprint, i) => ({ id: -1 - i, type: tool, footprint, anchor: footprint[0] })));
  }
  if (tool !== Tool.ZONE_COMMERCIAL && tool !== Tool.ZONE_INDUSTRIAL) return null;
  const type = tool === Tool.ZONE_COMMERCIAL ? 'commercial' : 'industrial';
  const refused = new Set(preview.rejected);
  const lots = cells.filter((cell) => !refused.has(cell)).map(({ x, y }) => ({ x, y, w: 1, h: 1 }));
  const reach = reachOfWorkplaces(world, type, lots, workplaceLots(map, type));
  // Not the homes that make way for the zone.
  const stays = (id: number | undefined) => id === undefined || !preview.affectedBuildingIds.has(id);
  const kept = ({ x, y }: TileCoord) => stays(map.getBuildings().getBuildingAt(x, y)?.id);
  return { ...reach, gains: reach.gains.filter(kept), shared: reach.shared.filter(kept), buildings: new Set([...reach.buildings].filter(stays)) };
}

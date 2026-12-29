import { expect, it } from 'vitest';
import { tileText } from './tileText';
import { doorOf } from '@/game/core/Building';
import type { Building } from '@/game/core/Building';
import { landValueForNextStep } from '@/game/core/growthBlockers';
import { deserializeWorldInto, serializeWorld } from '@/game/core/mapSerialization';
import { propagateServiceCoverage } from '@/game/core/serviceCoveragePropagation';
import { town } from '@/game/core/testTown';
import { TileType } from '@/game/core/Tile';
import { World } from '@/game/core/World';
import { executeClick, executeDrag, inspectTile, planAction } from '@/game/engine';
import { Tool, structureFootprint } from '@/game/tools';
import type { TileCoord } from '@/game/types/coordinates';

const STATIONS = { 'Police station': Tool.POLICE_STATION, 'Fire station': Tool.FIRE_STATION, Hospital: Tool.HOSPITAL, School: Tool.SCHOOL } as const;
type Service = (typeof STATIONS)[keyof typeof STATIONS];

const canStand = (world: World, tool: Tool, at: TileCoord) => planAction(tool, at, at, world).reason === null;
const around = ({ x, y }: TileCoord, reach: number) => Array.from({ length: (2 * reach + 1) ** 2 }, (_, i) => ({ x: x - reach + (i % (2 * reach + 1)), y: y - reach + Math.floor(i / (2 * reach + 1)) }));

/** The farthest free place for this service from which it is `way` tiles or less to the door: the worst that the sentence allows. */
function farthestSite(world: World, tool: Service, door: TileCoord, way: number): TileCoord | undefined {
  const cover = (anchor: TileCoord) => propagateServiceCoverage(world.getMap(), { iterStructures: () => [{ id: 0, type: tool, anchor, footprint: structureFootprint(anchor, tool) }] }, (type) => type === TileType.ROAD, () => true, world.serviceRange())[door.y * world.getMap().getWidth() + door.x];
  const least = Math.round(255 * (1 - way / world.serviceRange()));
  return around(door, way + 3).filter((at) => canStand(world, tool, at)).map((at) => ({ at, covers: cover(at) })).filter(({ covers }) => covers >= least).sort((a, b) => a.covers - b.covers)[0]?.at;
}

/** Places beside the door of a home one tile wide, and beside its whole side at the street of a wider one. */
function besideDoor(world: World, building: Building): TileCoord[] {
  const { structureRect: { x, y, w, h }, frontage } = building, door = doorOf(building);
  const front = Array.from({ length: frontage === 'N' || frontage === 'S' ? w : h }, (_, i) => (frontage === 'N' || frontage === 'S' ? { x: x + i, y: door.y } : { x: door.x, y: y + i }));
  return front.flatMap((tile) => around(tile, 1)).filter((at) => canStand(world, Tool.PARK, at));
}

it('promises that something is enough only where it is, wherever the player then builds it', () => {
  const kept = { park: 0, service: 0, both: 0 };
  // The town as it grew, and with its hospital elsewhere; the last one with land for another only in the south.
  for (const { hospital, zoned = false } of [{ hospital: null }, { hospital: { x: 29, y: 24 } }, { hospital: { x: 29, y: 19 } }, { hospital: { x: 29, y: 14 } }, { hospital: { x: 6, y: 20 } }, { hospital: { x: 29, y: 24 }, zoned: true }]) {
    const world = town();
    if (hospital) {
      executeClick(Tool.BULLDOZE, { x: 18, y: 8 }, world);
      expect(executeClick(Tool.HOSPITAL, hospital, world).changedTiles).toHaveLength(4);
    }
    if (zoned) executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 0 }, { x: 47, y: 20 }, world);
    const save = serializeWorld(world);
    for (const building of world.getMap().getBuildings().getAllBuildings()) {
      const door = doorOf(building), { text } = tileText(inspectTile(world, door)!, world.getMilestone()).lines[0];
      const promise = text.match(/ land value\. (A park(?: on a yard)? right beside its door is enough\.|(?:A|(It takes a park(?: on a yard)? right beside its door and a)) nearer (.+?)(?: is enough)?, up to (\d+) tiles away by road\.)/);
      if (!promise) continue;
      const [, all, both, name, way] = promise;
      const tool = name ? STATIONS[name as keyof typeof STATIONS] : null;
      const site = tool && farthestSite(world, tool, door, Number(way));
      if (tool) expect(site, `${all} At ${door.x}, ${door.y}`).toBeDefined();
      const parks: (TileCoord | null)[] = tool && !both ? [null] : besideDoor(world, building);
      expect(parks.length).toBeGreaterThan(0);
      if (parks[0]) expect(all.includes(' on a yard '), `${all} At ${door.x}, ${door.y}`).toBe(parks.every((at) => world.getMap().getBuildings().getBuildingAt(at!.x, at!.y) !== null));
      for (const park of parks) {
        const after = new World(48, 48, { regenerate: false });
        expect(deserializeWorldInto(after, save)).toBe(true);
        if (tool) executeClick(tool, site!, after);
        if (park) executeClick(Tool.PARK, park, after);
        expect(inspectTile(after, door)!.landValue, `${all} At ${door.x}, ${door.y}`).toBeGreaterThanOrEqual(landValueForNextStep(building.type, building.level));
        kept[both ? 'both' : tool ? 'service' : 'park']++;
      }
    }
  }
  for (const count of Object.values(kept)) expect(count).toBeGreaterThanOrEqual(5);
});

/** What stands on the pavement of a road tile, for those who draw it and those who mirror its lamps. In core, so it is the same from every side. Pure. */

import { contains } from '../core/buildingFootprint';
import { TileType, isZoneType } from '../core/Tile';
import type { World } from '../core/World';
import { turnOf } from './cityView';
import { roadAutoTile } from './roadAutoTile';
import { endlessHeights } from './terrain/tileCornerHeights';
import { frontAt } from './TileRenderer';
import { pavementObjects, type PavementObject } from './visuals/polygon/decorationPlacement';
import { bridges, isDevelopedLand, isPaved } from './visuals/polygon/roadDrawing';

/** Of the city as it is now. Null where there is no pavement. */
export function streetFurniture(core: World): (x: number, y: number) => PavementObject[] | null {
  const map = core.getMap();
  const rails = core.getRails();
  const stops = [core.getBusStops(), core.getEntrances()];
  const heightAt = endlessHeights(core.getTerrain());
  const typeAt = (x: number, y: number) => map.getTile(x, y)?.type;
  const isRoad = (x: number, y: number) => typeAt(x, y) === TileType.ROAD;
  const isDeveloped = (x: number, y: number) => {
    const type = typeAt(x, y);
    return type !== undefined && isDevelopedLand(type);
  };
  /** Nothing stands there that a small tree in front of it could hide: a meadow, a park or a yard. */
  const isOpen = (x: number, y: number) => {
    const type = typeAt(x, y);
    // A tree would grow through the deck of a track.
    if (type === undefined || rails.has(x, y)) return false;
    if (type === TileType.GRASS) return core.getStructureMap().getStructureAt(x, y) === null && !core.isWater(x, y);
    const building = isZoneType(type) ? map.getBuildings().getBuildingAt(x, y) : null;
    return type === TileType.PARK || (building !== null && !contains(building.structureRect, { x, y }));
  };
  return (x, y) => {
    if (!isRoad(x, y) || rails.has(x, y)) return null;
    const isRoadAt = (dx: number, dy: number) => isRoad(x + dx, y + dy);
    const isBridge = bridges(isRoadAt, (dx, dy) => heightAt(x + dx, y + dy));
    if (!isPaved(isRoadAt, (dx, dy) => isDeveloped(x + dx, y + dy), 0, 0, isBridge)) return null;
    // A shelter or an entrance of the subway takes their place.
    if (stops.some((layer) => layer.has(x, y))) return [];
    const place = turnOf(core).place({ x, y });
    return pavementObjects(place.x, place.y, roadAutoTile(isRoadAt), {
      isRoad: isRoadAt,
      canPlant: (dx, dy) => isOpen(x + dx, y + dy),
      isShop: (dx, dy) => frontAt(map, { x: x + dx, y: y + dy }) === 'shop',
      isBridge: isBridge(0, 0),
    });
  };
}

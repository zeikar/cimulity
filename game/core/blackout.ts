/**
 * What the player must know about buildings without power. Read-only: `World` takes the tax and the happiness itself.
 * A building needs power to appear, so each of these has lost it, and a new zone that waits for its first never counts.
 */

import type { TileCoord } from '../types/coordinates';
import type { Building } from './Building';
import { missingPower } from './nextStep';
import { isBuildingPowered } from './PowerMap';
import { ORTHOGONAL, touchesRoad } from './roadGraph';
import { buildingTax } from './taxes';
import { TileType } from './Tile';
import type { Tile } from './Tile';
import type { World } from './World';

/** Happiness a city loses when all its people are without power, and in proportion when some are. */
export const BLACKOUT_HAPPINESS = 0.2;

export interface Blackout {
  /** Buildings without power, abandoned ones included, and buildings in all. */
  readonly dark: number;
  readonly total: number;
  /** No home has power, so none can grow. */
  readonly homesDark: boolean;
  /** Tax the city misses a month; 0 when only abandoned buildings are dark. */
  readonly lostTax: number;
  /** 'plant': none stands. 'plant-road': no road touches one. 'road': none touches a dark building. 'join': the roads do not meet. */
  readonly cause: 'plant' | 'plant-road' | 'road' | 'join';
  /**
   * Where to repair, null without a plant. 'join': the end of the power line, see lineEnds, or else the dark building
   * beside a road that is nearest to a plant. 'road': the dark building nearest to a plant. 'plant-road': the plant.
   */
  readonly at: TileCoord | null;
  /** The other end of the road that is missing, without power; null where `at` is not the end of one. */
  readonly to: TileCoord | null;
}

/**
 * The ends of the shortest new road between a road with power (`at`) and one beside the `dark` buildings (`to`). Null when only
 * land that takes no road lies between: a straight distance would point at the other side of a block.
 */
function lineEnds(world: World, dark: readonly Building[]): { at: TileCoord; to: TileCoord } | null {
  const map = world.getMap();
  const beside = ({ x, y }: TileCoord) => ORTHOGONAL.flatMap(({ dx, dy }) => map.getTile(x + dx, y + dy) ?? []);
  const placeOf = ({ x, y }: Tile): TileCoord => ({ x, y });
  const isRoad = ({ type }: Tile) => type === TileType.ROAD;
  // As the Road tool has it, which also refuses zoned land. A slope is no matter: the road shapes its own ground.
  const isOpen = ({ x, y, type }: Tile) => (type === TileType.GRASS || type === TileType.DIRT) && !world.isWater(x, y);

  let reached = dark.flatMap(({ footprint }) => footprint.flatMap(beside)).filter(isRoad);
  /** Every tile that was reached, with the road tile that its new road began at: for a road, itself. */
  const startOf = new Map(reached.map((tile) => [tile, tile]));
  while (reached.length > 0) {
    const oneFurther: Tile[] = [];
    // Also visits what it adds: a road that stands costs nothing, so all its length is as near as its first tile.
    for (const tile of reached) {
      for (const next of beside(tile)) {
        if (startOf.has(next)) continue;
        if (isRoad(next)) {
          if (world.getPowerMap().isPowered(next.x, next.y)) return { at: placeOf(next), to: placeOf(startOf.get(tile)!) };
          reached.push(next);
          startOf.set(next, next);
        } else if (isOpen(next)) {
          oneFurther.push(next);
          startOf.set(next, startOf.get(tile)!);
        }
      }
    }
    reached = oneFurther;
  }
  return null;
}

/** Null while every building has power. */
export function blackout(world: World): Blackout | null {
  const power = world.getPowerMap();
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  const dark = buildings.filter((building) => !isBuildingPowered(building, power));
  if (dark.length === 0) return null;

  const plants = world.getStructureMap().getAllStructures().filter(({ type }) => type === 'power_plant');
  const toPlant = ({ x, y }: TileCoord) => Math.min(...plants.map(({ anchor }) => Math.hypot(anchor.x - x, anchor.y - y)));
  // A cut often takes the only road of one building and the power of many: joining the road of the many comes first.
  const besideRoad = dark.filter(({ footprint }) => touchesRoad(world.getMap(), footprint));
  const nearest = (besideRoad.length > 0 ? besideRoad : dark)
    .reduce((best, building) => (toPlant(building.anchor) < toPlant(best.anchor) ? building : best));
  const missing = missingPower(world);
  const cause = missing === 'join' && besideRoad.length === 0 ? 'road' : missing;
  const rate = world.getTaxRate();
  const ends = cause === 'join' ? lineEnds(world, besideRoad) : null;
  return {
    dark: dark.length,
    total: buildings.length,
    homesDark: !buildings.some((building) => building.type === 'residential' && isBuildingPowered(building, power)),
    lostTax: dark.reduce((sum, building) => sum + buildingTax(building, rate, true) - buildingTax(building, rate, false), 0),
    cause,
    at: cause === 'plant' ? null : cause === 'plant-road' ? plants[0].anchor : ends?.at ?? nearest.anchor,
    to: ends?.to ?? null,
  };
}

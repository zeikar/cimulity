/**
 * What the player must know about buildings without power. Read-only: `World` takes the tax and the happiness itself.
 * A building needs power to appear, so each of these has lost it, and a new zone that waits for its first never counts.
 */

import type { TileCoord } from '../types/coordinates';
import { missingPower } from './nextStep';
import { isBuildingPowered } from './PowerMap';
import { touchesRoad } from './roadGraph';
import { buildingTax } from './taxes';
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
  /** 'plant': none stands. 'plant-road': no road touches one. 'road': none touches the building at `at`. 'join': the roads do not meet. */
  readonly cause: 'plant' | 'plant-road' | 'road' | 'join';
  /** Where to repair: the dark building nearest to a plant, or the plant that no road touches. Null without a plant. */
  readonly at: TileCoord | null;
}

/** Null while every building has power. */
export function blackout(world: World): Blackout | null {
  const power = world.getPowerMap();
  const buildings = [...world.getMap().getBuildings().iterBuildings()];
  const dark = buildings.filter((building) => !isBuildingPowered(building, power));
  if (dark.length === 0) return null;

  const plants = world.getStructureMap().getAllStructures().filter(({ type }) => type === 'power_plant');
  const toPlant = ({ x, y }: TileCoord) => Math.min(...plants.map(({ anchor }) => Math.hypot(anchor.x - x, anchor.y - y)));
  const nearest = dark.reduce((best, building) => (toPlant(building.anchor) < toPlant(best.anchor) ? building : best));
  const missing = missingPower(world);
  const rate = world.getTaxRate();
  return {
    dark: dark.length,
    total: buildings.length,
    homesDark: !buildings.some((building) => building.type === 'residential' && isBuildingPowered(building, power)),
    lostTax: dark.reduce((sum, building) => sum + buildingTax(building, rate, true) - buildingTax(building, rate, false), 0),
    cause: missing === 'join' && !touchesRoad(world.getMap(), nearest.footprint) ? 'road' : missing,
    at: missing === 'plant' ? null : missing === 'plant-road' ? plants[0].anchor : nearest.anchor,
  };
}

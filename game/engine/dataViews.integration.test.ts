/** The data views must say the same as tile info, in a grown town that is then cut from half of what it needs. */

import { describe, expect, it } from 'vitest';
import type { World } from '../core/World';
import { BuildingColors, LAND_RAMP, STEP_COLORS, UTILITY_COLORS, landColor, rampColor } from '../render/dataViewColors';
import { Tool } from '../tools/Tool';
import { executeClick, executeDrag } from './CommandDispatcher';
import { BLOCKS, buildings, flatWorld, place, run, servicedTown } from './happinessTestTown';
import { inspectTile } from './inspectTile';

/** How many buildings each view gives each of its colours, all checked against tile info. */
function check(world: World) {
  const colors = new BuildingColors();
  const counts = { utilities: {} as Record<string, number>, services: Array(STEP_COLORS.length).fill(0) as number[] };
  for (const building of buildings(world)) {
    const info = inspectTile(world, building.footprint.at(-1)!)!;
    const has = info.powered ? (info.watered ? 'both' : 'power') : info.watered ? 'water' : 'neither';
    expect(colors.of('utilities', world)(building)).toBe(UTILITY_COLORS[has]);
    counts.utilities[has] = (counts.utilities[has] ?? 0) + 1;
    const reached = [info.serviceCovered, info.fireServiceCovered, info.hospitalServiceCovered, info.schoolServiceCovered].filter(Boolean).length;
    expect(colors.of('services', world)(building)).toBe(STEP_COLORS[reached]);
    counts.services[reached]++;
  }
  return counts;
}

function town(): World {
  const world = flatWorld();
  servicedTown(world, BLOCKS.length);
  run(world, 150);
  return world;
}

describe('data views and tile info', () => {
  it('agree on utilities and services, before and after roads and buildings are lost', () => {
    const world = town();
    const whole = check(world);
    expect(Object.keys(whole.utilities)).toEqual(['both']);
    expect(whole.services[4]).toBeGreaterThan(50);

    // The last column of blocks loses the town: the plant and the tower stand beside it.
    executeDrag(Tool.BULLDOZE, { x: 15, y: 1 }, { x: 15, y: 21 }, world);
    const cut = check(world);
    expect(cut.utilities.neither).toBeGreaterThan(0);
    expect(cut.utilities.both).toBeGreaterThan(0);
    expect(cut.services[0]).toBeGreaterThan(0);

    // Another tower for the part without one, then no plant at all.
    place(world, Tool.WATER_TOWER, 0, 2);
    executeClick(Tool.BULLDOZE, { x: 22, y: 10 }, world);
    expect(check(world).utilities).toEqual({ water: buildings(world).length });

    executeClick(Tool.BULLDOZE, { x: 7, y: 7 }, world);
    expect(check(world).services[3]).toBeGreaterThan(0);

    executeClick(Tool.BULLDOZE, { x: 0, y: 2 }, world);
    place(world, Tool.POWER_PLANT, 22, 10);
    executeClick(Tool.BULLDOZE, { x: 22, y: 9 }, world);
    expect(check(world).utilities.power).toBeGreaterThan(0);
  });

  it('agree on the land value of every tile where something can grow and of every home on it, and leave the others grey', () => {
    const world = town();
    place(world, Tool.PARK, 24, 24);
    const homes = buildings(world).filter(({ type }) => type === 'residential');
    expect(homes.length).toBeGreaterThan(20);
    for (const home of homes) {
      const { landValue } = inspectTile(world, home.footprint.at(-1)!)!;
      expect(new BuildingColors().of('land', world)(home)).toBe(rampColor(LAND_RAMP, Math.round(landValue * 255) / 255));
    }
    const seen = { land: 0, grey: 0 };
    for (const { x, y, type } of world.getMap().iterateTiles()) {
      const info = inspectTile(world, { x, y })!;
      const color = landColor(world, x, y);
      if (type === 'road' || info.structure !== null || info.landValue === 0) {
        expect(color).toBeNull();
        seen.grey++;
      } else {
        expect(color).toBe(rampColor(LAND_RAMP, Math.round(info.landValue * 255) / 255));
        seen.land++;
      }
    }
    expect(seen.land).toBeGreaterThan(200);
    expect(seen.grey).toBeGreaterThan(100);
  });
});

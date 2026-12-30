import { describe, it, expect } from 'vitest';
import {
  BuildingColors,
  COMMUTER_COLORS,
  LAND_RAMP,
  NO_DATA_COLOR,
  STEP_COLORS,
  TRAFFIC_RAMP,
  UTILITY_COLORS,
  WORKPLACE_COLORS,
  ZONE_LETTER_COLORS,
  buildingEmploymentShares,
  emptyZoneLetter,
  greyGround,
  greyOf,
  isSource,
  landColor,
  rampColor,
} from './dataViewColors';
import type { DataView } from './dataView';
import { channels, contrast, GROUND, over } from './groundTestColors';
import { SUBWAY } from './visuals/style/buildingColors';
import { LOT_ALPHA } from './overlays/DataViewOverlay';
import type { StructureType } from '@/game/core/StructureMap';
import { World } from '@/game/core/World';
import { GameMap } from '@/game/core/Map';
import { BuildingMap, type BuildingType } from '@/game/core/Building';
import { TileType, createTile } from '@/game/core/Tile';
import type { Frontage } from '@/game/core/buildingFootprint';
import type { CommuteFlow } from '@/game/core/laborMarket';
import { POPULATION_PER_TILE_LEVEL } from '@/game/core/growthConstants';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function addBuilding(
  bm: BuildingMap,
  x: number,
  y: number,
  type: BuildingType,
  frontage: Frontage,
  opts: { level?: number; abandoned?: boolean } = {},
) {
  return bm.addBuilding({
    type,
    level: opts.level ?? 1,
    density: 0,
    age: 0,
    abandoned: opts.abandoned ?? false,
    frontage,
    footprint: [{ x, y }],
    anchor: { x, y },
    structureRect: { x, y, w: 1, h: 1 },
  });
}

/** A road with homes on one side and shops on the other. */
function town(): World {
  const world = new World(10, 10, { regenerate: false });
  for (let x = 1; x <= 6; x++) world.getMap().setTile(x, 1, createTile(x, 1, TileType.ROAD));
  addBuilding(world.getMap().getBuildings(), 1, 0, 'residential', 'S', { level: 2 });
  addBuilding(world.getMap().getBuildings(), 2, 0, 'residential', 'S', { abandoned: true });
  addBuilding(world.getMap().getBuildings(), 5, 0, 'commercial', 'S', { level: 5 });
  world.markLaborDirty();
  return world;
}

const idxOf = (w: number, x: number, y: number) => y * w + x;

describe('the ramps', () => {
  // Machado, Oliveira and Fernandes 2009, severity 1, on linear RGB.
  const SIGHT = {
    normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  };
  type Sight = keyof typeof SIGHT;
  const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  /** CIE Lab of a colour as such an eye sees it. */
  function lab(color: number, sight: Sight): number[] {
    const rgb = channels(color).map(linear);
    const seen = SIGHT[sight].map((row) => Math.min(1, Math.max(0, row.reduce((sum, m, i) => sum + m * rgb[i], 0))));
    const [x, y, z] = [[0.4339, 0.3763, 0.1899], [0.2126, 0.7152, 0.0722], [0.0177, 0.1095, 0.8729]]
      .map((row) => row.reduce((sum, m, i) => sum + m * seen[i], 0))
      .map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116));
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const apart = (a: number, b: number, sight: Sight) => Math.hypot(...lab(a, sight).map((v, i) => v - lab(b, sight)[i]));
  const along = (ramp: readonly number[]) => Array.from({ length: 21 }, (_, i) => rampColor(ramp, i / 20));
  // Each with its stops and with all that it shows.
  const cases = (Object.keys(SIGHT) as Sight[]).flatMap((sight) =>
    ([['traffic', TRAFFIC_RAMP, along(TRAFFIC_RAMP)], ['the steps', STEP_COLORS, STEP_COLORS], ['land', LAND_RAMP, along(LAND_RAMP)]] as const)
      .map(([name, stops, shown]) => [name, sight, stops, shown] as const));

  it.each(cases)('%s: one way from dark to light with %s', (_, sight, __, shown) => {
    const lightness = shown.map((color) => lab(color, sight)[0]);
    const change = lightness.at(-1)! - lightness[0];
    for (let i = 1; i < lightness.length; i++) expect((lightness[i] - lightness[i - 1]) * Math.sign(change)).toBeGreaterThan(0);
    expect(Math.abs(change)).toBeGreaterThan(35);
  });

  it.each(cases)('%s: the stops stand apart from each other, and all that is shown from grey, with %s', (_, sight, stops, shown) => {
    stops.forEach((color, i) => {
      for (const other of stops.slice(i + 1)) expect(apart(color, other, sight)).toBeGreaterThan(15);
    });
    for (const color of shown) expect(apart(color, NO_DATA_COLOR, sight)).toBeGreaterThan(15);
  });

  it.each(Object.keys(SIGHT) as Sight[])('the four colours of Utilities stand far apart, and land apart from grey ground and roads, with %s', (sight) => {
    const colors = Object.values(UTILITY_COLORS);
    colors.forEach((color, i) => {
      for (const other of colors.slice(i + 1)) expect(apart(color, other, sight)).toBeGreaterThan(40);
      expect(apart(color, NO_DATA_COLOR, sight)).toBeGreaterThan(20);
    });
    // A lot is much paler than its building.
    for (const color of colors) for (const yard of [GROUND.yardResidential, GROUND.yardCommercial, GROUND.yardIndustrial]) {
      expect(apart(over(color, LOT_ALPHA, greyGround(yard)), greyGround(GROUND.grass), sight)).toBeGreaterThan(15);
    }
    for (const color of along(LAND_RAMP)) for (const ground of [GROUND.grass, GROUND.road]) expect(apart(color, greyGround(ground), sight)).toBeGreaterThan(20);
  });

  it.each(Object.keys(SIGHT) as Sight[])('shops and industry stand apart from each other, from all land and from grey, with %s', (sight) => {
    const { commercial, industrial } = WORKPLACE_COLORS;
    expect(apart(commercial, industrial, sight)).toBeGreaterThan(20);
    for (const color of [commercial, industrial]) {
      for (const other of [NO_DATA_COLOR, greyGround(GROUND.grass)]) expect(apart(color, other, sight)).toBeGreaterThan(15);
      // Homes in the colours of land stand right beside them.
      for (const other of along(LAND_RAMP)) expect(apart(color, other, sight)).toBeGreaterThan(35);
    }
  });

  it.each(Object.keys(SIGHT) as Sight[])('homes, jobs and the tunnels of the subway stand apart from each other and from grey, with %s', (sight) => {
    const colors = [...Object.values(COMMUTER_COLORS), SUBWAY.line];
    colors.forEach((color, i) => {
      for (const other of [...colors.slice(i + 1), NO_DATA_COLOR]) expect(apart(color, other, sight)).toBeGreaterThan(20);
    });
  });

  it.each(Object.keys(SIGHT) as Sight[])('the letter on an empty zone looks like no colour of any view, with %s', (sight) => {
    const shown = [...along(TRAFFIC_RAMP), ...STEP_COLORS, ...along(LAND_RAMP), ...Object.values(UTILITY_COLORS), ...Object.values(WORKPLACE_COLORS), ...Object.values(COMMUTER_COLORS), NO_DATA_COLOR];
    for (const mark of Object.values(ZONE_LETTER_COLORS)) {
      for (const color of shown) expect(apart(mark, color, sight)).toBeGreaterThan(15);
    }
  });

  it('gives its stops at even steps, and its ends beyond them', () => {
    expect([0, 1 / 3, 2 / 3, 1].map((t) => rampColor(LAND_RAMP, t))).toEqual(LAND_RAMP);
    expect([-1, 2].map((t) => rampColor(TRAFFIC_RAMP, t))).toEqual([TRAFFIC_RAMP[0], TRAFFIC_RAMP[2]]);
    expect(rampColor([0x000000, 0x204060], 0.5)).toBe(0x102030);
  });
});

describe('the grey map', () => {
  const spread = (color: number) => Math.max(...channels(color)) - Math.min(...channels(color));

  it('takes all colour from a building and keeps what is lighter lighter', () => {
    const greys = [0x000000, 0xb83232, 0xc77b4a, 0xffffff].map(greyOf);
    expect(greys.map(spread)).toEqual([0, 0, 0, 0]);
    expect(greys).toEqual([...greys].sort((a, b) => a - b));
    // Tinted, a white wall is nearly the colour of the legend.
    expect(greys.at(-1)! & 0xff).toBeGreaterThan(250);
  });

  it('leaves the ground nearly grey, calmer than it was, with water darker and bluer than any land', () => {
    const { water, ...land } = GROUND;
    for (const color of Object.values(land)) {
      expect(spread(greyGround(color))).toBeLessThan(20);
      expect(contrast(greyGround(color), greyGround(water))).toBeLessThan(contrast(0xffffff, water));
    }
    const [r, , b] = channels(greyGround(water));
    expect(b - r).toBeGreaterThan(15);
    for (const color of [land.grass, land.sand, land.heath, land.dirt]) expect(greyGround(color)).toBeGreaterThan(greyGround(water));
  });
});

describe('BuildingColors', () => {
  it('colours a building in Jobs by the quarters of its share, says nothing of an abandoned one, and follows the city', () => {
    const world = town();
    const colors = new BuildingColors();
    const [home, derelict, shop] = world.getMap().getBuildings().iterBuildings();
    const fill = (level: number) => {
      home.level = level;
      world.markLaborDirty();
      const { share } = buildingEmploymentShares(world.getMap(), world.getMap().getBuildings(), world.getLaborMarket().getFlows()).get(shop.id)!;
      return [share, STEP_COLORS.indexOf(colors.of('jobs', world)(shop)!)];
    };
    expect([1, 2, 3, 4, 5].map(fill)).toEqual([[0.2, 0], [0.4, 1], [0.6, 2], [0.8, 3], [1, 4]]);
    expect(colors.of('jobs', world)(home)).toBe(STEP_COLORS[4]);
    expect(colors.of('jobs', world)(derelict)).toBeNull();
    home.abandoned = true;
    world.markLaborDirty();
    expect(colors.of('jobs', world)(home)).toBeNull();
  });

  it('tells in the view of the subway where people live and work, and nothing of what stands empty', () => {
    const world = town();
    const colorOf = new BuildingColors().of('subway', world);
    expect(Array.from(world.getMap().getBuildings().iterBuildings(), colorOf)).toEqual([COMMUTER_COLORS.homes, null, COMMUTER_COLORS.jobs]);
  });

  it('says nothing about buildings in Traffic', () => {
    const world = town();
    for (const building of world.getMap().getBuildings().iterBuildings()) expect(new BuildingColors().of('traffic', world)(building)).toBeNull();
  });

  it('marks shops and industry in Land value, abandoned ones too, and gives homes the colour of their land as it is now', () => {
    const world = town();
    const [home, derelict, shop] = world.getMap().getBuildings().iterBuildings();
    const factory = addBuilding(world.getMap().getBuildings(), 6, 0, 'industrial', 'S')!;
    // Nothing gives its land a value.
    const remote = addBuilding(world.getMap().getBuildings(), 0, 9, 'residential', 'S')!;
    const color = (building: typeof home) => new BuildingColors().of('land', world)(building);
    const colors: (number | null)[] = [];
    for (const abandoned of [false, true]) {
      shop.abandoned = factory.abandoned = abandoned;
      world.markLandValueDirty();
      expect([derelict, remote, shop, factory].map(color)).toEqual([null, null, WORKPLACE_COLORS.commercial, WORKPLACE_COLORS.industrial]);
      colors.push(color(home));
      expect(colors.at(-1)).toBe(landColor(world, 1, 0));
      for (const x of [1, 2, 3]) world.getMap().setTile(x, 1, createTile(x, 1, TileType.GRASS));
    }
    expect(colors[0]).not.toBeNull();
    expect(colors[1]).not.toBe(colors[0]);
  });
});

// That it agrees with tile info is shown in game/engine/dataViews.integration.test.ts.
describe('landColor', () => {
  it('says nothing about roads and water, nor about land worth nothing', () => {
    const world = town();
    world.recomputeLandValue();
    expect(landColor(world, 3, 1)).toBeNull();
    expect(landColor(world, 3, 2)).not.toBeNull();
    expect(landColor(world, 3, 9)).toBeNull();
    world.getTerrain().setPlayerVertexHeight(4, 3, 0);
    expect(landColor(world, 3, 2)).toBeNull();
  });
});

describe('emptyZoneLetter', () => {
  it('names the three types, and says nothing about built and unzoned tiles', () => {
    const world = town();
    const map = world.getMap();
    const zones = [TileType.ZONE_RESIDENTIAL, TileType.ZONE_COMMERCIAL, TileType.ZONE_INDUSTRIAL];
    zones.forEach((type, i) => map.setTile(1 + i, 2, createTile(1 + i, 2, type)));
    expect(zones.map((_, i) => emptyZoneLetter(map, 1 + i, 2))).toEqual(['R', 'C', 'I']);
    addBuilding(map.getBuildings(), 1, 2, 'residential', 'N');
    expect([[1, 2], [3, 1], [8, 8], [-1, 0]].map(([x, y]) => emptyZoneLetter(map, x, y))).toEqual([null, null, null, null]);
  });
});

describe('isSource', () => {
  const SERVICES: StructureType[] = ['police_station', 'fire_station', 'hospital', 'school'];
  const PLANTS: StructureType[] = ['power_plant', 'water_tower'];
  it.each<[DataView, StructureType[]]>([['none', []], ['traffic', []], ['jobs', []], ['utilities', PLANTS], ['services', SERVICES], ['land', []], ['subway', ['central_station']]])(
    'in %s is true of %j only', (view, sources) => {
      const types: StructureType[] = [...PLANTS, ...SERVICES, 'park', 'central_station'];
      expect(types.filter((type) => isSource(view, type))).toEqual(sources);
    });
});

// ---------------------------------------------------------------------------
// buildingEmploymentShares
// ---------------------------------------------------------------------------

describe('buildingEmploymentShares', () => {
  // Grid layout (width=10, height=5):
  //   row 0: R at (1,0) frontage S → access node (1,1)
  //          C at (5,0) frontage S → access node (5,1)
  //   row 1: ROAD cells at x=1..5
  //   row 2: abandoned R at (3,2) — no road on row 3
  //   row 3: (nothing)
  //   row 4: R at (7,4) — no road on row 5, which is out-of-bounds → node=-1

  const W = 10;

  function makeFixture() {
    const map = new GameMap(W, 6);
    // Road row 1: x=1..5
    for (let x = 1; x <= 5; x++) {
      map.setTile(x, 1, createTile(x, 1, TileType.ROAD));
    }
    const bm = new BuildingMap(W, 6);
    // Residential at (1,0) → access (1,1)
    const res = addBuilding(bm, 1, 0, 'residential', 'S', { level: 2 });
    // Commercial at (5,0) → access (5,1), level 2 → 2 levels of capacity
    const com = addBuilding(bm, 5, 0, 'commercial', 'S', { level: 2 });
    // Abandoned residential at (3,0) → access (3,1), but abandoned
    const aband = addBuilding(bm, 3, 0, 'residential', 'S', { abandoned: true });
    // Road-less residential: place at (8,0) frontage S → would need (8,1) road, not present
    const noRoad = addBuilding(bm, 8, 0, 'residential', 'S', { level: 1 });
    return { map, bm, res, com, aband, noRoad };
  }

  it('fully employed residential: share 1, hasData true', () => {
    const { map, bm, res } = makeFixture();
    // The level-2 R's whole workforce leaves node (1,1) matched.
    const flows: CommuteFlow[] = [
      { originNode: idxOf(W, 1, 1), destNode: idxOf(W, 5, 1), count: 2 * POPULATION_PER_TILE_LEVEL },
    ];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(res!.id);
    expect(entry).toBeDefined();
    expect(entry!.hasData).toBe(true);
    expect(entry!.share).toBe(1);
  });

  it('half-filled C/I dest: share 0.5, hasData true', () => {
    const { map, bm, com } = makeFixture();
    // Commercial is level 2; only one level's worth of its capacity is matched.
    const flows: CommuteFlow[] = [
      { originNode: idxOf(W, 1, 1), destNode: idxOf(W, 5, 1), count: POPULATION_PER_TILE_LEVEL },
    ];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(com!.id);
    expect(entry).toBeDefined();
    expect(entry!.hasData).toBe(true);
    expect(entry!.share).toBe(0.5);
  });

  it('abandoned building: share 0, hasData false', () => {
    const { map, bm, aband } = makeFixture();
    const flows: CommuteFlow[] = [];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(aband!.id);
    expect(entry).toBeDefined();
    expect(entry!.hasData).toBe(false);
    expect(entry!.share).toBe(0);
  });

  it('road-less building with workers: share 0, hasData true (fully unemployed, not "no data")', () => {
    const { map, bm, noRoad } = makeFixture();
    const flows: CommuteFlow[] = [];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(noRoad!.id);
    expect(entry).toBeDefined();
    // Road-less but has workers → real failure data (the lowest step), not grey "no data".
    expect(entry!.hasData).toBe(true);
    expect(entry!.share).toBe(0);
  });

  it('no flows: residential with road access gets share 0, hasData true (has workers)', () => {
    const { map, bm, res } = makeFixture();
    const flows: CommuteFlow[] = [];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(res!.id);
    expect(entry).toBeDefined();
    expect(entry!.hasData).toBe(true);
    expect(entry!.share).toBe(0);
  });

  it('no flows: C/I with road access gets share 0, hasData true (has capacity)', () => {
    const { map, bm, com } = makeFixture();
    const flows: CommuteFlow[] = [];
    const result = buildingEmploymentShares(map, bm, flows);
    const entry = result.get(com!.id);
    expect(entry).toBeDefined();
    expect(entry!.hasData).toBe(true);
    expect(entry!.share).toBe(0);
  });
});

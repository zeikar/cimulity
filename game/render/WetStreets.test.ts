import { Container, type Mesh } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom, type CityView } from './cityView';
import { ELEVATION_HEIGHT, SEA_LEVEL } from '../core/Terrain';
import { screenToTileRaw } from './IsoTransform';
import { Turn, type Direction } from './turn';
import { LAMPLIGHTS } from './visuals/style/daylight';
import { SIGNS } from './visuals/style/buildingColors';
import { ASPHALT, DRY, LOOKS, PAVING, WetStreets, hollows, mirrorPicture, mirrorsOf, streetsOf } from './WetStreets';

const SIZE = 24;
const LAMP = 0xffb84e;
/** The height of flat land in px. */
const LAND = (SEA_LEVEL + 1) * ELEVATION_HEIGHT;

/** Two streets that cross at (12, 12), with homes on all four sides of both. */
function town({ powered = true, commercial = false, level = 4 } = {}): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const map = world.getMap();
  for (let i = 4; i < 20; i++) for (const [x, y] of [[i, 12], [12, i]]) map.setTile(x, y, createTile(x, y, TileType.ROAD));
  for (let i = 5; i < 19; i++) for (const side of [11, 13]) for (const [x, y] of [[i, side], [side, i]]) {
    if (i > 10 && i < 14) continue;
    map.setTile(x, y, createTile(x, y, commercial ? TileType.ZONE_COMMERCIAL : TileType.ZONE_RESIDENTIAL));
    map.getBuildings().addBuilding({ type: commercial ? 'commercial' : 'residential', footprint: [{ x, y }], anchor: { x, y }, level, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y, w: 1, h: 1 } });
  }
  world.getPowerMap().isPowered = () => powered;
  return world;
}
const from = (world: World, direction: Direction) => seenFrom(world, new Turn(direction, SIZE, SIZE));
const isLamp = ({ look }: { look: number }) => look >= LOOKS;

const mirrors = (city: CityView, low?: boolean) => mirrorsOf(city, streetsOf(city), low);

describe('the lights of the city in wet streets', () => {
  it.each([0, 1, 2, 3] as const)('begin on the street and go straight down the picture over asphalt, after %d quarter turns', (direction) => {
    const city = from(town(), direction);
    const { cells, width } = streetsOf(city);
    const cellAt = (x: number, y: number) => cells[Math.floor(y * 16) * width + Math.floor(x * 16)];
    const found = mirrors(city);
    expect([found.some(isLamp), found.filter((one) => !isLamp(one)).length > 30]).toEqual([true, true]);
    for (const { quad, points, down } of found) {
      quad.forEach(({ x, y }, i) => {
        const at = screenToTileRaw(x, y + LAND);
        expect([at.x - points[i][0], at.y - points[i][1]].every((away) => Math.abs(away) < 1e-6)).toBe(true);
      });
      expect([quad[3].x - quad[0].x, quad[2].x - quad[1].x].every((aside) => Math.abs(aside) < 1e-6)).toBe(true);
      expect(down > 0 && down <= 1).toBe(true);
      const way = Array.from({ length: 200 }, (_, i) => { const t = (i / 200) * (points[3][0] - points[0][0]); return [0, 1].map((side) => cellAt(points[side][0] + t, points[side][1] + t)); }).flat();
      expect(way.filter((cell) => cell === ASPHALT).length).toBeGreaterThan(way.length / 8);
    }
  });

  it('are those of windows and signs that are on, and only of street lamps where buildings are low blocks', () => {
    expect(mirrors(town({ powered: false }))).toEqual([]);
    const left = town();
    for (const building of left.getMap().getBuildings().iterBuildings()) building.abandoned = true;
    for (const found of [mirrors(left), mirrors(town(), true)]) expect([found.length > 0, found.every(isLamp)]).toEqual([true, true]);

    const colors = (world: World) => new Set(mirrors(world).map(({ color }) => color));
    for (const color of colors(town())) expect([LAMP, ...LAMPLIGHTS.residential]).toContain(color);
    expect(SIGNS.some((sign) => colors(town({ commercial: true })).has(sign))).toBe(true);
  });

  it('follow the ground', () => {
    const [flat, high] = [0, 3].map((height) => {
      const world = town();
      for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, SEA_LEVEL + 1 + height);
      return mirrors(world);
    });
    expect(high.length).toBe(flat.length);
    high.forEach(({ quad }, i) => quad.forEach(({ y }, k) => expect(flat[i].quad[k].y - y).toBeCloseTo(3 * ELEVATION_HEIGHT)));
  });

  it('fade towards the sides and the foot, so that no edge of a picture is seen', () => {
    for (let look = 0; look < LOOKS * 2; look++) {
      const picture = mirrorPicture(look);
      const at = (x: number, y: number) => picture[y * 32 + x];
      expect(Math.max(...picture)).toBeGreaterThan(0.5);
      for (const light of picture) expect(light >= 0 && light <= 1).toBe(true);
      for (let y = 0; y < 96; y++) expect(Math.max(at(0, y), at(31, y))).toBeLessThan(0.13);
      for (let x = 0; x < 32; x++) expect(at(x, 95)).toBeLessThan(0.04);
    }
  });
});

describe('puddles', () => {
  it('can lie on all of a street in town but its verge, and on the asphalt of a road through the land', () => {
    const across = (world: World) => { const { cells, width } = streetsOf(world); return Array.from({ length: 16 }, (_, i) => cells[(12 * 16 + i) * width + 8 * 16 + 8]); };
    const road = new World(SIZE, SIZE, { regenerate: false });
    for (let x = 4; x < 20; x++) road.getMap().setTile(x, 12, createTile(x, 12, TileType.ROAD));
    const count = (cells: number[], kind: number) => cells.filter((cell) => cell === kind).length;
    expect([DRY, PAVING, ASPHALT].map((kind) => count(across(road), kind))).toEqual([8, 0, 8]);
    expect([DRY, PAVING, ASPHALT].map((kind) => count(across(town()), kind))).toEqual([4, 4, 8]);
  });

  it('are the same from every side of their picture, which repeats', () => {
    const picture = hollows();
    const step = (a: number, b: number) => Math.abs(picture[a] - picture[b]);
    for (let i = 0; i < 128; i++) expect(Math.max(step(i * 128, i * 128 + 127), step(i, 127 * 128 + i))).toBeLessThan(0.35);
  });
});

it('draws nothing in dry weather, puddles by day and the streaks under street lamps', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const parent = new Container();
  const streets = new WetStreets(parent);
  const city = from(town(), 0);
  const render = (wet: number, street: number, revision = 1, zoom = 1) => {
    streets.render(city, revision, { wet, falling: 0, street, sky: 0x9fe0f4, low: false, zoom }, 0.1);
    return parent.children.filter(({ visible }) => visible).length;
  };
  expect([render(0, 1), parent.children.length]).toEqual([0, 0]);
  expect([render(1, 0), render(1, 1), render(0.5, 1, 2), render(1, 0), render(0, 0)]).toEqual([1, 2, 2, 1, 0]);
  // From afar puddles are only noise.
  expect([render(1, 0, 1, 0.5), render(1, 1, 1, 0.5)]).toEqual([0, 1]);
  const [puddles, streaks] = parent.children as Mesh[];
  render(0.5, 0.5);
  expect(streaks.alpha).toBeCloseTo(0.25, 2);
  expect(puddles.tint).toBe(0x9fe0f4);
  streets.destroy();
  expect(parent.children).toEqual([]);
  vi.unstubAllGlobals();
});

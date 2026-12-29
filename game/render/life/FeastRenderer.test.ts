import { Container, type Mesh } from 'pixi.js';
import { beforeEach, expect, it } from 'vitest';
import { World } from '../../core/World';
import { TileType, createTile } from '../../core/Tile';
import { daylightAt } from '../visuals/style/daylight';
import type { Feast } from './feast';
import { FeastRenderer } from './FeastRenderer';

const DAY = daylightAt(13), NIGHT = daylightAt(23);
const view = { left: -400, right: 400, top: -100, bottom: 500, zoom: 1 };
let world: World, sky: Container, feast: FeastRenderer;

beforeEach(() => {
  world = new World(12, 12, { regenerate: false });
  for (let x = 0; x < 12; x++) world.getMap().setTile(x, 4, createTile(x, 4, TileType.ROAD));
  world.getStructureMap().addStructure({ type: 'park', anchor: { x: 5, y: 5 }, footprint: [{ x: 5, y: 5 }] });
  sky = new Container();
  feast = new FeastRenderer(sky);
});

/** The feast goes on for `seconds`, and then the tint of the balloons and of the fireworks that show, null for none. */
const after = (seconds: number, isDay: boolean) => {
  for (let i = 0; i < seconds * 10; i++) feast.render(world, view, 0.1, true, isDay ? DAY : NIGHT, isDay);
  return sky.children.map((mesh) => (mesh.alpha > 0 ? (mesh as Mesh).tint : null));
};
const start = (kind: Feast) => feast.start(world, kind);

it('has balloons in the light of the hour, and fire that shines by itself also while balloons are up', () => {
  start('last');
  expect(after(5, true)).toEqual([DAY.built, 0xffffff]);
  expect(after(1, false)).toEqual([NIGHT.built, 0xffffff]);
});

it('goes on with fireworks when it gets dark, and with balloons when it gets light', () => {
  start('people');
  expect(after(4, true)).toEqual([DAY.built, null]);
  expect(after(8, false)).toEqual([null, 0xffffff]);
  expect(after(5, true)).toEqual([DAY.built, null]);
  // Still over in time.
  expect(after(6, true)).toEqual([null, null]);
});

it('is not cut short by a feast that would end before it', () => {
  start('last');
  after(10, false);
  start('tier');
  // The one for a tier would have ended.
  expect(after(20, false)).toEqual([null, 0xffffff]);
  after(12, false);
  start('tier');
  expect(after(10, false)).toEqual([null, 0xffffff]);
});

it('knows how long it has rested from the last feast, or since the city was opened, while the game was not paused', () => {
  after(30, true);
  feast.render(world, view, 0, true, DAY, true);
  expect(feast.rested).toBeCloseTo(30);
  start('year');
  expect(feast.rested).toBe(0);
  expect(after(5, true)).toEqual([DAY.built, 0xffffff]);
  expect(feast.rested).toBeCloseTo(5);
});

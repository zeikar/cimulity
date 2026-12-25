import { Container } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { World } from '../../core/World';
import { DepthOrder } from '../depthOrder';
import { TRAIN } from '../visuals/style/buildingColors';
import { LAMPLIGHT, NOON, daylightAt, times } from '../visuals/style/daylight';
import { SUMMER } from '../visuals/style/seasons';
import { CAR_LAMPS } from './carShape';
import { CarTraffic } from './carTraffic';
import { SMOKE_SWATCHES } from './chimneySmoke';
import { Construction } from './construction';
import { FootTraffic } from './footTraffic';
import { LifeRenderer, swatchesIn } from './LifeRenderer';

it('lets no car wait for people who stand still because they are too far away to be seen', () => {
  vi.spyOn(FootTraffic.prototype, 'isCrossed').mockReturnValue(true);
  const step = vi.spyOn(CarTraffic.prototype, 'step');
  const world = new World(8, 8, { regenerate: false });
  const depth = new DepthOrder();
  depth.update(world);
  const life = new LifeRenderer(new Container());
  const all = { minX: 0, minY: 0, maxX: 7, maxY: 7 };
  const waitsAt = (zoom: number) => {
    const view = { left: -300, right: 300, top: 0, bottom: 300, zoom };
    life.render(world, depth, () => [], { terrain: all, buildings: all }, view, 1 / 60, 1, new Construction(), [], false, { hour: 12, season: SUMMER });
    return step.mock.lastCall![4]?.isCrossed(1, 1, 0) ?? false;
  };
  expect([1, 0.55, 1].map(waitsAt)).toEqual([true, false, true]);
  life.destroy();
  vi.restoreAllMocks();
});

it('dims what moves with the ground, but no lamp of a car, and lights the windows of a train with the streets', () => {
  const day = swatchesIn(NOON);
  const at = (hour: number, color: number) => swatchesIn(daylightAt(hour))[day.indexOf(color)];
  for (const lamp of CAR_LAMPS) expect(at(23, lamp)).toBe(lamp);
  expect(at(23, TRAIN.body)).toBe(times(TRAIN.body, daylightAt(23).ground));
  expect(at(23, TRAIN.window)).toBe(LAMPLIGHT);
  expect(at(20.3, TRAIN.window)).toBe(times(TRAIN.window, daylightAt(20.3).ground));
});

it('gives smoke the light of its chimney, so that it is not blue at night', () => {
  const day = swatchesIn(NOON);
  const { built } = daylightAt(23);
  for (const smoke of SMOKE_SWATCHES) expect(swatchesIn(daylightAt(23))[day.indexOf(smoke)]).toBe(times(smoke, built));
});

it('darkens smoke before snow, and nothing else', () => {
  const [day, onSnow] = [swatchesIn(NOON), swatchesIn(NOON, 1)];
  expect(day.filter((color, i) => color !== onSnow[i])).toEqual([...SMOKE_SWATCHES]);
});

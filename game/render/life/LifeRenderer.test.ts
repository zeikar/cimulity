import { expect, it } from 'vitest';
import { TRAIN } from '../visuals/style/buildingColors';
import { LAMPLIGHT, NOON, daylightAt, times } from '../visuals/style/daylight';
import { CAR_LAMPS } from './carShape';
import { SMOKE_SWATCHES } from './chimneySmoke';
import { swatchesIn } from './LifeRenderer';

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

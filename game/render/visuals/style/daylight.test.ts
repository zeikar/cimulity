import { describe, expect, it } from 'vitest';
import { HOME_PAINT, HOME_TOWER_WALLS, HOME_WALLS } from './buildingColors';
import { NOON, backdropAt, daylightAt, isLeafy, lightBetween, times } from './daylight';
import { LAWN, LEAF, LEAF_2 } from './sharedColors';
import { LIGHT, inShade } from './tone';

const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
const every = (step: number) => Array.from({ length: Math.floor(24 / step) }, (_, i) => i * step);

describe('the light of a time of day', () => {
  it('is plain by day, for half of the cycle', () => {
    for (const hour of [7.2, 8, 12, 19.4]) expect(daylightAt(hour)).toEqual(NOON);
    expect(NOON).toMatchObject({ built: 0xffffff, ground: 0xffffff, water: 0xffffff, rock: 0xffffff, street: 0 });
    expect(NOON.lamps.every((on) => on === 0)).toBe(true);
  });

  it('never jumps: no channel of a light moves more than one step in a frame at the highest speed, also at midnight', () => {
    // A sixtieth of a second, in hours.
    const frame = 1.6 / 60 / 25;
    for (const hour of every(frame)) {
      const [a, b] = [daylightAt(hour), daylightAt((hour + frame) % 24)];
      const largest = Math.max(...(['built', 'ground', 'water', 'rock', 'sky'] as const).flatMap((key) => channels(a[key]).map((c, i) => Math.abs(c - channels(b[key])[i]))));
      if (largest > 1) expect(largest, `at ${hour}`).toBe(1);
    }
  });

  it('has every lamp on after the dusk, most of them late at night and none by day', () => {
    const onAt = (hour: number) => daylightAt(hour).lamps.filter((on) => on > 0).length;
    expect([20, 22.4, 3, 7].map(onAt)).toEqual([0, 15, 10, 0]);
    expect(daylightAt(22.4).street).toBe(1);
  });

  it('fades a lamp in and out over 0.06 hours', () => {
    // Group 0 comes on in the evening and goes out in the morning, group 2 goes out early.
    for (const [group, from] of [[0, 20.1], [0, 5.1], [2, 23.3]]) expect(daylightAt(from + 0.03).lamps[group]).toBeCloseTo(0.5);
  });
});

describe('the backdrop', () => {
  const luma = (color: number) => channels(color).reduce((sum, c, i) => sum + c * [0.3, 0.59, 0.11][i], 0);

  it('is the sky in the middle, a little lighter and warmer above and a little deeper below, at every quarter of an hour', () => {
    for (const hour of every(0.25)) {
      const light = daylightAt(hour);
      const { top, middle, foot, shadow } = backdropAt(light);
      expect(middle).toBe(light.sky);
      const warmth = (color: number) => channels(color)[0] - channels(color)[2];
      expect(warmth(top), `at ${hour}`).toBeGreaterThan(warmth(middle));
      for (const [a, b] of [[top, middle], [middle, foot]]) {
        expect(luma(a) - luma(b), `at ${hour}`).toBeGreaterThan(5);
        expect(luma(a) - luma(b), `at ${hour}`).toBeLessThan(45);
      }
      for (const c of channels(shadow)) expect(c).toBeLessThan(255);
    }
  });

  it('has a weaker shadow of the map at night', () => {
    expect(luma(backdropAt(daylightAt(0)).shadow)).toBeGreaterThan(luma(backdropAt(NOON).shadow) + 20);
  });
});

it('takes a plant on a building for a part of the ground, but no wall', () => {
  for (const plant of [LAWN, LEAF.light, LEAF.shade, LEAF_2.light]) expect(isLeafy(plant)).toBe(true);
  for (const wall of [...HOME_WALLS.flat(), ...HOME_PAINT.map(({ wall }) => wall), ...HOME_TOWER_WALLS.flat()]) for (const light of [LIGHT.left, LIGHT.right]) expect(isLeafy(inShade(wall, light)), wall.toString(16)).toBe(false);
});

it('finds the light that takes another back, and none that would add to it', () => {
  const [ground, lifted] = [0x8ca6f4, 0xb5c4f4];
  const back = times(lifted, lightBetween(lifted, ground));
  channels(back).forEach((c, i) => expect(Math.abs(c - channels(ground)[i])).toBeLessThanOrEqual(1));
  expect([lightBetween(ground, ground), lightBetween(ground, lifted), lightBetween(0, 0)]).toEqual([0xffffff, 0xffffff, 0]);
});

it('leaves white in the colour of the light, and black black', () => {
  expect([times(0xffffff, 0xd6b9d8), times(0, 0xd6b9d8), times(0xff8000, 0xbcbfe2)]).toEqual([0xd6b9d8, 0, 0xbc6000]);
});

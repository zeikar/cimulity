import { describe, expect, it } from 'vitest';
import { HOME_PAINT, HOME_TOWER_WALLS, HOME_WALLS } from './buildingColors';
import { NOON, backdropAt, daylightAt, hourOf, inWeather, isLeafy, lightBetween, sheenOf, times, wayTo } from './daylight';
import { LAWN, LEAF, LEAF_2 } from './sharedColors';
import { LIGHT, inShade } from './tone';

const channels = (color: number) => [16, 8, 0].map((shift) => (color >> shift) & 255);
const luma = (color: number) => channels(color).reduce((sum, c, i) => sum + c * [0.3, 0.59, 0.11][i], 0);
const warmth = (color: number) => channels(color)[0] - channels(color)[2];
const every = (step: number) => Array.from({ length: Math.floor(24 / step) }, (_, i) => i * step);

describe('the light of a time of day', () => {
  it('is plain round noon, nearly so when a city opens, and another one at every other hour', () => {
    for (const hour of [10.5, 12, 14]) expect(daylightAt(hour)).toEqual(NOON);
    expect(NOON).toMatchObject({ built: 0xffffff, shade: 0xffffff, ground: 0xffffff, water: 0xffffff, rock: 0xffffff, road: 0xffffff, paved: 0xffffff, plot: 0xffffff, pane: 0xffffff, glowing: 0, street: 0 });
    expect(NOON.lamps.every((on) => on === 0)).toBe(true);
    const morning = daylightAt(8);
    for (const c of [morning.built, morning.ground].flatMap(channels)) expect(c).toBeGreaterThanOrEqual(255 - 16);
    expect(morning.lamps).toEqual(NOON.lamps);
    for (const hour of every(0.25)) if (hour < 10.5 || hour > 14) expect(daylightAt(hour), `at ${hour}`).not.toEqual(NOON);
  });

  it('turns from gold to rose and violet in the evening, and leaves the walls away from the sun cooler and darker than the others', () => {
    for (let hour = 14.5; hour < 22.5; hour += 0.25) {
      const { built, shade } = daylightAt(hour);
      expect(warmth(shade), `at ${hour}`).toBeLessThan(warmth(built));
      expect(luma(shade), `at ${hour}`).toBeLessThan(luma(built));
    }
    const [honey, gold, rose, blue] = [16.5, 18.2, 20.1, 21.6].map((hour) => warmth(daylightAt(hour).built));
    expect([gold > honey, rose > gold, blue < 0]).toEqual([true, true, true]);
  });

  it('has a night darker than any other hour', () => {
    const night = daylightAt(0);
    for (const key of ['built', 'shade', 'ground', 'water', 'rock', 'sky'] as const) for (const hour of every(0.25)) expect(luma(daylightAt(hour)[key]), `${key} at ${hour}`).toBeGreaterThanOrEqual(luma(night[key]));
  });

  it('never jumps: no channel of a light moves more than one step in a frame at the highest speed, also at midnight', () => {
    // A sixtieth of a second, in hours.
    const frame = 1.6 / 60 / 25;
    for (const hour of every(frame)) {
      const [a, b] = [daylightAt(hour), daylightAt((hour + frame) % 24)];
      const largest = Math.max(...(['built', 'shade', 'ground', 'water', 'rock', 'sky', 'glow'] as const).flatMap((key) => channels(a[key]).map((c, i) => Math.abs(c - channels(b[key])[i]))));
      if (largest > 1) expect(largest, `at ${hour}`).toBe(1);
    }
  });

  it('has every lamp on after the dusk, most of them late at night and none by day', () => {
    const onAt = (hour: number) => daylightAt(hour).lamps.filter((on) => on > 0).length;
    expect([19.6, 22.6, 3, 7].map(onAt)).toEqual([0, 15, 10, 0]);
    expect(daylightAt(22.6).street).toBe(1);
  });

  it('fades a lamp in and out over 0.06 hours', () => {
    // Group 0 comes on in the evening and goes out in the morning, group 2 goes out early.
    for (const [group, from] of [[0, 19.7], [0, 5.1], [2, 23.3]]) expect(daylightAt(from + 0.03).lamps[group]).toBeCloseTo(0.5);
  });
});

it('knows how far the light has come at every hour, and the hour back from it', () => {
  let last = -1;
  for (const hour of [...every(0.1), 24]) {
    expect(wayTo(hour)).toBeGreaterThan(last);
    expect(hourOf((last = wayTo(hour)))).toBeCloseTo(hour, 9);
  }
  expect([wayTo(20) - wayTo(19) > 10 * (wayTo(13) - wayTo(12)), wayTo(0)]).toEqual([true, 0]);
});

it('lays the low sun on the water, but not at noon or at night, and rose only while it is low', () => {
  expect([12, 0, 22.6].map((hour) => sheenOf(daylightAt(hour)).cover)).toEqual([0, 0, 0]);
  const [gold, orange] = [17, 19.3].map((hour) => sheenOf(daylightAt(hour)));
  expect(orange.cover).toBeGreaterThan(gold.cover);
  expect([gold.far === gold.shore, channels(orange.far)[2] < channels(orange.shore)[2]]).toEqual([true, true]);
});

describe('the backdrop', () => {
  it('is the sky in the middle, a little lighter and warmer above and a little deeper below, at every quarter of an hour', () => {
    for (const hour of every(0.25)) {
      const light = daylightAt(hour);
      const { top, middle, foot, shadow } = backdropAt(light);
      expect(middle).toBe(light.sky);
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

  it('has a warm horizon at noon and a light, clear blue below it, but no such blue by a low sun or at night', () => {
    const { top, upper, middle } = backdropAt(NOON);
    expect(warmth(top)).toBeGreaterThan(30);
    expect(warmth(upper)).toBeLessThan(warmth(middle));
    expect(luma(upper) - luma(middle)).toBeGreaterThan(25);
    for (const hour of [0, 19.3, 20.1]) {
      const light = daylightAt(hour);
      expect(backdropAt(light).upper, `at ${hour}`).toBe(light.sky);
    }
  });

  it('has light clouds with a darker shade and outline by day, peach at sunset and rose after it, which hardly show at night', () => {
    for (const hour of every(0.25)) {
      const { middle, cloud, cloudShade, cloudLine } = backdropAt(daylightAt(hour));
      expect(luma(cloud), `at ${hour}`).toBeGreaterThan(luma(cloudShade));
      expect(luma(cloudShade), `at ${hour}`).toBeGreaterThan(luma(middle));
      expect(luma(cloudLine), `at ${hour}`).toBeLessThan(luma(middle));
    }
    expect(Math.abs(warmth(backdropAt(NOON).cloud))).toBeLessThan(10);
    expect([19.3, 20.1].map((hour) => warmth(backdropAt(daylightAt(hour)).cloud) > 30)).toEqual([true, true]);
    expect([12, 0].map((hour) => backdropAt(daylightAt(hour)).cloudy > 0.2)).toEqual([true, false]);
  });

  it('glows most at sunset and not at noon, and has stars only once the street lamps are on', () => {
    expect([12, 19.3, 20.1].map((hour) => backdropAt(daylightAt(hour)).glowing)).toEqual([0, 1, 1]);
    expect([12, 20.1, 22.6].map((hour) => backdropAt(daylightAt(hour)).stars)).toEqual([0, 0, 1]);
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

describe('the light in rain and fog', () => {
  const FAIR = { cloud: 0, fog: 0, wet: 0 };
  const SHOWER = { cloud: 1, fog: 0, wet: 1 };
  const loss = (a: number, b: number) => (luma(a) - luma(b)) / luma(a);

  it('is that of the hour in fair weather', () => {
    for (const hour of every(1)) expect(inWeather(daylightAt(hour), FAIR)).toEqual(daylightAt(hour));
  });

  it('is a little duller in a shower, under a greyer sky, with darker asphalt, and never gloomy', () => {
    const rain = inWeather(NOON, SHOWER);
    for (const key of ['built', 'ground'] as const) {
      expect(loss(NOON[key], rain[key]), key).toBeGreaterThan(0.02);
      expect(loss(NOON[key], rain[key]), key).toBeLessThan(0.12);
    }
    expect(warmth(rain.sky)).toBeGreaterThan(warmth(NOON.sky));
    expect(loss(NOON.road, rain.road)).toBeGreaterThan(0.2);
    expect(rain.paved).toBe(NOON.paved);
  });

  it('takes nothing more from a night but on wet asphalt', () => {
    const night = daylightAt(0);
    const rain = inWeather(night, SHOWER);
    for (const key of ['built', 'shade', 'ground', 'water', 'lamps', 'street'] as const) expect(rain[key], key).toEqual(night[key]);
    expect(luma(rain.road)).toBeLessThan(luma(night.road));
  });

  it('has a pale sky in fog, and no stars under clouds', () => {
    const dawn = daylightAt(6);
    expect(Math.abs(warmth(inWeather(dawn, { ...FAIR, fog: 1 }).sky))).toBeLessThan(Math.abs(warmth(dawn.sky)) + 1);
    expect([backdropAt(daylightAt(0)).stars, backdropAt(daylightAt(0), 1).stars]).toEqual([1, 0]);
  });
});

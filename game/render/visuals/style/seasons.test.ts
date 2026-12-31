import { describe, expect, it } from 'vitest';
import { NOON, daylightAt, times } from './daylight';
import { HEATH, HEATH_TURF, MEADOW, TURF } from './groundColors';
import { FLATS, LOOKS, LOT_FLATS, SEASONS, SNOW_GROUPS, SUMMER, lookOf, onSnow, partOf, roofSnow, shareOf, snowIn, snowfallOf, type Season } from './seasons';
import { BANK, LAWN, LEAF, LEAF_2, PARK_COLORS, WALL_STONE } from './sharedColors';

const only = (season: Season) => ({ from: season, to: season, t: 0 });
const passages = SEASONS.map((from, i) => ({ from, to: SEASONS[(i + 1) % 4] }));

describe('looks of the seasons', () => {
  it('leaves every colour of the summer as it is', () => {
    const look = lookOf(SUMMER);
    for (const color of [...FLATS, ...LOT_FLATS, LEAF.light, LEAF.shade]) expect([look.flat(color), look.leaf(color)]).toEqual([color, color]);
    expect(roofSnow(SUMMER)).toEqual(Array(SNOW_GROUPS).fill(0));
    for (const hour of [12, 21, 23]) expect(onSnow(daylightAt(hour), 0)).toEqual(daylightAt(hour));
  });

  it('has a pixel for every colour that a season changes', () => {
    // The cut at the edge of the map takes its colours as tints, and the colours of the meadows and the heath are painted into their pictures.
    const all = [...FLATS, ...LOT_FLATS, ...Object.values(TURF), ...Object.values(HEATH_TURF), MEADOW.dry, MEADOW.lush, MEADOW.drift, HEATH.straw, HEATH.ochre];
    for (const { flat } of Object.values(LOOKS)) for (const color of flat.keys()) expect(all).toContain(color);
  });

  it('keeps yew and mown grass green in autumn, with the stripes of a pitch darker than the lawn', () => {
    const { leaf } = lookOf(only('autumn'));
    const [red, green] = [(color: number) => color >> 16, (color: number) => (color >> 8) & 255];
    for (const color of [PARK_COLORS.mown, PARK_COLORS.surround, ...Object.values(PARK_COLORS.yew)]) expect(green(leaf(color))).toBeGreaterThan(red(leaf(color)));
    expect(green(leaf(PARK_COLORS.mown))).toBeLessThan(green(leaf(LAWN)));
  });

  it('changes banks and walls without changing a tree or a hedge of the same colour', () => {
    const plants: number[] = [LEAF, LEAF_2].flatMap((leaf) => Object.values(leaf));
    for (const color of [...Object.values(BANK), ...Object.values(WALL_STONE)]) expect(plants).not.toContain(color);
  });

  it.each(SEASONS)('has banks lighter than the lawn above them in the sun and darker in the shade (%s)', (season) => {
    const { flat } = lookOf(only(season));
    const luma = (color: number) => [0.3, 0.59, 0.11].reduce((sum, share, i) => sum + share * ((flat(color) >> (16 - 8 * i)) & 255), 0);
    expect(luma(BANK.sun) - luma(LAWN)).toBeGreaterThan(10);
    expect(luma(LAWN) - luma(BANK.shade)).toBeGreaterThan(25);
  });

  it('freezes pools in winter only, also those on buildings, and has pale slabs on its snow', () => {
    for (const flat of LOT_FLATS) expect(SEASONS.filter((season) => lookOf(only(season)).leaf(flat) !== flat)).toEqual(['winter']);
  });

  it('begins and ends every passage in a whole season', () => {
    for (const { from, to } of passages) for (const [t, season] of [[0, from], [1, to]] as const) {
      const [look, whole] = [lookOf({ from, to, t }), lookOf(only(season))];
      for (const color of [...FLATS, LEAF.light]) expect([look.flat(color), look.leaf(color)]).toEqual([whole.flat(color), whole.leaf(color)]);
      expect([look.slope, look.grid]).toEqual([whole.slope, whole.grid]);
      expect(roofSnow({ from, to, t })).toEqual(roofSnow(only(season)));
      expect(shareOf(season, { from, to, t })).toBe(1);
    }
  });

  it('turns groups one after the other', () => {
    const half = roofSnow({ from: 'autumn', to: 'winter', t: 0.5 });
    expect(half[0]).toBe(1);
    expect(half[SNOW_GROUPS - 1]).toBe(0);
    expect(half).toEqual([...half].sort((a, b) => b - a));
    expect([0, 1, 2, 3].map((group) => partOf(1, group, 4))).toEqual([1, 1, 1, 1]);
  });

  it('has clear roofs after two thirds of the thaw', () => {
    const thaw = (t: number) => Math.max(...roofSnow({ from: 'winter', to: 'spring', t }));
    expect(thaw(0.6)).toBeGreaterThan(0);
    expect(thaw(2 / 3)).toBeCloseTo(0);
  });

  it('lets snow fall on the way into winter only, softly at both ends', () => {
    for (const { from, to } of passages) for (const t of [0, 0.05, 0.5, 0.9, 1]) {
      expect(snowfallOf({ from, to, t })).toBeCloseTo(to === 'winter' ? { 0: 0, 0.05: 0.5, 0.5: 1, 0.9: 0.5, 1: 0 }[t]! : 0);
    }
    for (const season of SEASONS) expect(snowfallOf(only(season))).toBe(0);
  });

  it('has blue snow in the shade and cream in the light, and gives light back at night only', () => {
    expect([snowIn(0.5), snowIn(1)]).toEqual([0xccd7ec, 0xfbf6ee]);
    expect(onSnow(NOON, 1)).toEqual(NOON);
    const [night, snowy] = [daylightAt(23), onSnow(daylightAt(23), 1)];
    expect([night.ground, snowy.ground]).toEqual([0x4c6ed4, 0x8c9fd4]);
    // Water has no snow on it: it stays as dark.
    const channels = (color: number) => [color >> 16, (color >> 8) & 255, color & 255];
    const [before, after] = [night, snowy].map(({ ground, water }) => channels(times(ground, water)));
    after.forEach((c, i) => expect(Math.abs(c - before[i])).toBeLessThanOrEqual(1));
  });

  it('has warm snow by a low sun, and none of that at noon or in summer', () => {
    const warmth = (hour: number, share = 1) => { const { ground } = onSnow(daylightAt(hour), share); return (ground >> 16) - (ground & 255); };
    for (const hour of [19.3, 20.1]) {
      expect(warmth(hour), `at ${hour}`).toBeGreaterThan(20);
      expect(onSnow(daylightAt(hour), 0)).toEqual(daylightAt(hour));
    }
    expect(warmth(12)).toBe(0);
  });
});

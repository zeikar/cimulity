/**
 * The light of every hour: each colour of the day is multiplied with one of a few lights; lamps are not. A light over the finished
 * look, not a second set of colours. Looks only: no rule asks for it, and no save knows it. Pure.
 */

/** A window with a lamp behind it, and the share of windows that have one. */
export const LAMPLIGHT = 0xffdc86;
export const LIT_SHARE = 0.48;
/** What the lamps of a building have instead, by its use: amber or rose in homes, cream, cool white or yellow in offices, orange in factories. Any redder, they would be a wall in the light of the dusk. */
export const LAMPLIGHTS = { residential: [0xffcc62, 0xffd6c4], commercial: [0xffe4a8, 0xc6e8f4, LAMPLIGHT], industrial: [0xffae4a] } as const;
/** Buildings have their lamps on and off in so many groups, one after the other. */
export const LAMP_GROUPS = 15;

export interface Daylight {
  /** On everything built: roofs, and walls that face the sun. */
  built: number;
  /** On walls that face away from it. By day the shade in their own colours is enough; a low sun leaves them the violet of the sky. */
  shade: number;
  /** On the ground, trees and what moves. Bluer in the evening, because rose turns grass to mud. */
  ground: number;
  /** On water, over that of the ground, which leaves blue almost as it is: a lake would shine like noon in a dark land. */
  water: number;
  /** On bare rock, over that of the ground: grey takes all of its blue, and a hilltop would look like a lake. At night it leaves an even grey: with less blue rock is olive. */
  rock: number;
  /** Behind the map. */
  sky: number;
  /** The sun or the moon behind the horizon, and 0..1 for how strongly it glows. */
  glow: number;
  glowing: number;
  /**
   * On asphalt, on light paving, on empty zones and on panes without power, over that of the ground or of what is built: in a dark
   * night one light for all would leave them too close to what is beside them.
   */
  road: number;
  paved: number;
  plot: number;
  pane: number;
  /** Street lamps and their light on the ground, 0..1. */
  street: number;
  /** 0..1 for each group of windows. */
  lamps: readonly number[];
}

/** The four of them at night. */
const BY_LAMPS = { road: 0xb8a0c0, paved: 0xfff4ff, plot: 0xe0d8e4, pane: 0x464658 } as const;

const NIGHT = [0x746eb6, 0x5852a4, 0x4c6ed4, 0xb4ac94, 0xffb85f, 0x1c2456, 0x6a78c0, 0.35, 1] as const;
const DAY = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xa9c3cc, 0xffe8b8, 0, 0] as const;

/**
 * [hour, built, shade, ground, water, rock, sky, glow, glowing, street]. From one line to the next the light runs evenly. Water
 * loses its blue first and then its brightness, or on the way it would have the colour of a shop zone. The night is as dark as the
 * ground can be: with 8% less light on it `contrast.test.ts` finds grass in autumn too close to sand and dirt.
 */
const HOURS: readonly (readonly [number, number, number, number, number, number, number, number, number, number])[] = [
  [0, ...NIGHT],
  [4.4, ...NIGHT],
  // First grey, then a pink sunrise and a cool, fresh morning.
  [5.2, 0x9088c4, 0x7274b8, 0x7c94e4, 0xc4b8a4, 0xffcc84, 0x5a66a0, 0xd8a8cc, 0.5, 0.9],
  [5.9, 0xf4c2c6, 0xa9a2d6, 0xbcc0ec, 0xffffd8, 0xffe8bc, 0xb09cc4, 0xffb0a8, 0.85, 0.3],
  [6.4, 0xffe6d6, 0xcfcdea, 0xf0f7f6, 0xffffff, 0xfff4e0, 0xc4c4d8, 0xffd4c0, 0.7, 0],
  [8, 0xfdfcfa, 0xe9f1ff, 0xf1f8fb, 0xffffff, 0xffffff, 0xa6cbdc, 0xfff0dc, 0.25, 0],
  [10.5, ...DAY],
  [14, ...DAY],
  // Honey, gold, orange, rose, violet, blue.
  [16.5, 0xfff5dc, 0xf6ecf2, 0xfffaec, 0xfffaff, 0xffffff, 0xb8c6c2, 0xffe6a8, 0.4, 0],
  [18.2, 0xffe2a8, 0xd4c0e4, 0xfff2d8, 0xfff0ff, 0xfff0d8, 0xd8c6ac, 0xffd070, 0.8, 0],
  [19.3, 0xffc48a, 0xac90d4, 0xfae6d6, 0xffe8ff, 0xffecd0, 0xe2a69a, 0xffa040, 1, 0],
  [20.1, 0xffae98, 0x8878c8, 0xd8d4e0, 0xffe0f4, 0xffe4b0, 0xbc80ac, 0xff7a58, 1, 0],
  [20.8, 0xc484b8, 0x7268bc, 0x9ca8e8, 0xf0f0c8, 0xffe4a8, 0x6f5e9c, 0xe8708c, 0.9, 0.7],
  [21.6, 0x867cc0, 0x625eb0, 0x6884dc, 0xccc0a8, 0xfccc78, 0x384484, 0x9a80c4, 0.6, 1],
  [22.6, ...NIGHT],
  [24, ...NIGHT],
];

const ramp = (from: number, hours: number, hour: number): number => Math.min(1, Math.max(0, (hour - from) / hours));
export const mixColor = (a: number, b: number, t: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum * 256 + Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t), 0);

/** Hours in which a lamp comes on, a second and a half at 1x. */
const FADE = 0.06;

/** One group in three sleeps before the morning. */
export const isEarly = (group: number): boolean => group % 3 === 2;

function lampAt(group: number, hour: number): number {
  const evening = ramp(19.7 + group * 0.12, FADE, hour);
  if (isEarly(group)) return evening * (1 - ramp(23.2 + group * 0.05, FADE, hour));
  return hour > 12 ? evening : 1 - ramp(5.1 + group * 0.09, FADE, hour);
}

/** How much of the low sun there is for glass and water to give back, 0..1. The square, because a little of it only makes them dull. */
export const lowSun = ({ glowing, street }: Pick<Daylight, 'glowing' | 'street'>): number => glowing ** 2 * (1 - street);

/** `hour` in 0..24. */
export function daylightAt(hour: number): Daylight {
  const next = Math.max(1, HOURS.findIndex(([from]) => from > hour));
  const [a, b] = [HOURS[next - 1], HOURS[next]];
  const t = (hour - a[0]) / (b[0] - a[0]);
  // In steps too small to be seen, or the sheet of the trees would be painted in almost every frame of a dusk.
  const share = (i: 8 | 9) => Math.round((a[i] + (b[i] - a[i]) * t) * 100) / 100;
  const [built, shade, ground, water, rock, sky, glow] = ([1, 2, 3, 4, 5, 6, 7] as const).map((i) => mixColor(a[i], b[i], t));
  const street = share(9);
  const glowing = share(8);
  const byLamps = (light: number, much = street) => mixColor(0xffffff, light, much);
  return {
    built, shade, ground, water, rock, sky, glow, glowing, street,
    road: byLamps(BY_LAMPS.road), paved: byLamps(BY_LAMPS.paved), plot: byLamps(BY_LAMPS.plot),
    // In the low sun too, when the shade of a wall is as dark as they are.
    pane: byLamps(BY_LAMPS.pane, Math.min(1, 2 * Math.max(street, lowSun({ glowing, street })))),
    lamps: Array.from({ length: LAMP_GROUPS }, (_, group) => lampAt(group, hour)),
  };
}

/** The dull light of a shower, on what is built and on the ground, which hardly loses any blue, or meadows and empty zones would be too close, and the grey that it makes of a sky; the pale sky of fog. */
const DULL = { built: 0xe4e8ee, ground: 0xf1f6fe, sky: 0xdfeaf6, fog: 0xf4f2ee } as const;
/** It takes this share of the colour of a low sun. */
const PALER = 0.25;
const SKIES = { cloud: 0.6, fog: 0.6 } as const;
/** What wet asphalt leaves of the light, by day and under street lamps. Paving stays as light as it is, or it would be too close to grass. */
const WET = { day: 0xb8b2c6, night: 0xa09cba } as const;
const greyOf = (color: number): number => Math.round(((color >> 16) & 255) * 0.3 + ((color >> 8) & 255) * 0.59 + (color & 255) * 0.11) * 0x010101;

/** The light of an hour under clouds, in fog and with water on the streets, each 0..1. At night clouds take nothing more: it is as dark as the ground can be. */
export function inWeather(light: Daylight, { cloud, fog, wet }: { cloud: number; fog: number; wet: number }): Daylight {
  if (cloud + fog + wet === 0) return light;
  const day = 1 - light.street;
  // On the ground and the water it is over before the lamps are on: there is no room left for it then.
  const early = Math.max(0, 1 - 12 * light.street);
  const dull = (color: number, by: number) => times(mixColor(color, greyOf(color), PALER * cloud * day), mixColor(0xffffff, by, cloud * day));
  const sky = mixColor(light.sky, times(greyOf(light.sky), DULL.sky), SKIES.cloud * cloud * (1 - 0.6 * light.street));
  return {
    ...light,
    built: dull(light.built, DULL.built), shade: mixColor(light.shade, greyOf(light.shade), 0.5 * PALER * cloud * day), ground: times(light.ground, mixColor(0xffffff, DULL.ground, cloud * early)),
    sky: mixColor(sky, times(mixColor(greyOf(light.built), light.built, 0.6), DULL.fog), SKIES.fog * fog),
    glowing: Math.round(light.glowing * (1 - 0.8 * cloud * early) * (1 - 0.4 * fog * early) * 100) / 100,
    road: times(light.road, mixColor(0xffffff, mixColor(WET.day, WET.night, light.street), wet)),
  };
}

/** Steps of a channel, of 255, that the fastest light goes in an hour, from each line of the table to the next. Not 0 where all stand still: windows go dark in the night, and a run has to come out of noon. */
const PACES = HOURS.slice(1).map((b, i) => {
  const a = HOURS[i];
  const steps = ([1, 2, 3, 4, 5, 6] as const).flatMap((k) => [16, 8, 0].map((shift) => Math.abs(((a[k] >> shift) & 255) - ((b[k] >> shift) & 255))));
  return Math.max(a[9] === 1 ? 25 : 1, Math.max(...steps) / (b[0] - a[0]));
});
/** How far the light has come since midnight, in such steps. A run at an even pace of it is quick by day and slow in a dusk. */
export const wayTo = (hour: number): number => PACES.reduce((sum, pace, i) => sum + pace * Math.min(HOURS[i + 1][0] - HOURS[i][0], Math.max(0, hour - HOURS[i][0])), 0);
/** The hour in which it has come so far. */
export function hourOf(way: number): number {
  const i = Math.min(PACES.length - 1, HOURS.findLastIndex(([from]) => wayTo(from) <= way));
  return HOURS[i][0] + (way - wayTo(HOURS[i][0])) / PACES[i];
}

/**
 * On low blocks. By day that of the ground: a sunset on walls would take the colours that tell their uses apart. Under street lamps that
 * of what is built: the ground is so blue then that all shops would shine in it.
 */
export const blockLight = ({ ground, built, street }: Pick<Daylight, 'ground' | 'built' | 'street'>): number => mixColor(ground, built, street);
/** On those with a sign. White paper in the dark is as violet as a shop, so more light is on it. */
export const plateLight = (light: Pick<Daylight, 'ground' | 'built' | 'street'>): number => mixColor(blockLight(light), 0xffffff, 0.3 * light.street);

export const NOON: Daylight = daylightAt(12);

/** So much more green than anything else is a plant. The pale green walls of homes have less. */
const LEAFY = 24;

/** Does a part of a building with this colour take the light of the ground? There can be gardens on it. */
export function isLeafy(color: number): boolean {
  const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  return g - Math.max(r, b) > LEAFY;
}

export const times = (color: number, light: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum * 256 + Math.round((((color >> shift) & 255) * ((light >> shift) & 255)) / 255), 0);

/** The light on the paper of signs and panels at night. They are read at every hour, so it dims less than any other, and leaves them out of the sunset. */
const NIGHT_PAPER = 0xe4d6c2;
/** In steps of 3 of 255, which cannot be seen: each one paints all panels again, some dozens in a dusk. */
export function onPaper({ street }: Pick<Daylight, 'street'>): number {
  const light = mixColor(0xffffff, NIGHT_PAPER, street);
  return [16, 8, 0].reduce((sum, shift) => sum * 256 + 255 - 3 * Math.round((255 - ((light >> shift) & 255)) / 3), 0);
}

/** Behind the map: colours from the horizon down to the foot of the window, and what the shadow of the map leaves of them. */
export interface BackdropLight {
  top: number;
  /** Between the two the gradient leans towards it. */
  upper: number;
  middle: number;
  foot: number;
  shadow: number;
  glow: number;
  /** 0..1, as `stars`. */
  glowing: number;
  stars: number;
  /** Clouds: where the light falls, where it does not, and their outline. */
  cloud: number;
  cloudShade: number;
  cloudLine: number;
  /** 0..1: how much of the sky they cover. */
  cloudy: number;
}

/** The horizon has the light that falls on buildings, on cream: rose in the evening. The foot is a deeper sky. */
const [HORIZON, DEEP] = [0xfff3e8, 0xd2dcea];
/** The horizon while the sun is high, warm against the blue, and the light blue between them, or they would meet in a dull grey. */
const [HAZE, CLEAR] = [0xffe6d0, 0xc4e8fc];
/** At noon; at night, when hardly any light is left that the map could take; and by a low sun, where blue on orange would be brown. */
const SHADOW = { day: 0x8c9ab6, night: 0xb4b6cc, low: 0x9284c4 } as const;

/** Clouds have the light that falls on buildings, on white, a little paler; their shade and outline have the colour of the sky. */
const CLOUD = { white: 0xfafaf6, rose: 0xffd4dc, line: 0xbccbdc } as const;

const high = ({ glowing, street }: Daylight) => (1 - glowing) * (1 - street);
const whiteOf = (light: Daylight) => mixColor(times(CLOUD.white, light.built), mixColor(CLOUD.white, CLOUD.rose, lowSun(light)), 0.25 + 0.2 * lowSun(light));

/** `cloud`: 0..1, before the stars. */
export const backdropAt = (light: Daylight, cloud = 0): BackdropLight => ({
  top: mixColor(light.sky, times(mixColor(HORIZON, HAZE, high(light)), light.built), 0.45 + 0.5 * high(light)),
  upper: mixColor(light.sky, times(CLEAR, light.built), high(light)),
  middle: light.sky,
  foot: times(light.sky, DEEP),
  shadow: mixColor(mixColor(SHADOW.day, SHADOW.night, light.street), SHADOW.low, 0.8 * lowSun(light)),
  glow: light.glow,
  glowing: light.glowing,
  stars: ramp(0.7, 0.3, light.street) * (1 - cloud),
  cloud: whiteOf(light),
  cloudShade: mixColor(light.sky, whiteOf(light), 0.45),
  cloudLine: times(light.sky, CLOUD.line),
  cloudy: 0.88 - 0.74 * light.street,
});

/** The sky of a low sun on the water: its colour at the shore and far out, and how much of the water it covers. */
export interface Sheen {
  shore: number;
  far: number;
  cover: number;
}
const [LILAC, ROSE] = [0xd49ae0, 0xff98d0];
/** What water and snow give back of a low sun: rose with a little of its glow. More orange would be the grey of rock without red and green. */
export const sunOn = ({ glow }: Pick<Daylight, 'glow'>): number => mixColor(glow, ROSE, 0.8);

/** Far out it has the colour of the sun, but only once the sun is low; before that and at the shore it is lilac, because between blue and rose lies the grey of rock. */
export function sheenOf(light: Daylight): Sheen {
  const low = lowSun(light);
  return { shore: LILAC, far: mixColor(LILAC, sunOn(light), ramp(0.6, 0.35, low)), cover: Math.round(80 * low) / 100 };
}

/** The light that makes `to` out of `from`. It can only take away: a channel in which `to` has more stays as it is. */
export const lightBetween = (from: number, to: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum * 256 + Math.min(255, Math.round((255 * ((to >> shift) & 255)) / Math.max(1, (from >> shift) & 255))), 0);

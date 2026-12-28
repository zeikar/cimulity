/**
 * The light of every hour: each colour of the day is multiplied with one of two lights; lamps are not. A light over the finished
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
  /** On everything built. */
  built: number;
  /** On the ground, trees and what moves. Bluer in the evening, because rose turns grass to mud. */
  ground: number;
  /** On water, over that of the ground, which leaves blue almost as it is: a lake would shine like noon in a dark land. */
  water: number;
  /** On bare rock, over that of the ground: grey takes all of its blue, and a hilltop would look like a lake. */
  rock: number;
  /** Behind the map. */
  sky: number;
  /** Street lamps and their light on the ground, 0..1. */
  street: number;
  /** 0..1 for each group of windows. */
  lamps: readonly number[];
}

const NIGHT = [0xa5a0d6, 0x8ca6f4, 0xc8c0a8, 0xffd48e, 0x4c5a92, 1] as const;
const DAY = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xa9c3cc, 0] as const;

/**
 * [hour, built, ground, water, rock, sky, street]. From one line to the next the light runs evenly. Water loses its blue first and
 * then its brightness, or on the way it would have the colour of a shop zone.
 */
const HOURS: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [0, ...NIGHT],
  [5, ...NIGHT],
  [5.9, 0xd3bade, 0xb6bfe8, 0xffffd0, 0xffeab6, 0xa79dc4, 0.6],
  [6.5, 0xffe3d0, 0xf4eee4, 0xffffff, 0xffffff, 0xdcc4c4, 0],
  [7.2, ...DAY],
  [19.4, ...DAY],
  [20.2, 0xffe6c4, 0xfbf4e4, 0xffffff, 0xffffff, 0xdccbb8, 0],
  [21, 0xe6bccc, 0xc8cbe6, 0xffffd0, 0xfff0c9, 0xc3a2c0, 0.7],
  [21.6, 0xc2a8d6, 0xb4bbe6, 0xe0dcb8, 0xffecb6, 0x8a7fb4, 1],
  [22.4, ...NIGHT],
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
  const evening = ramp(20.1 + group * 0.1, FADE, hour);
  if (isEarly(group)) return evening * (1 - ramp(23.2 + group * 0.05, FADE, hour));
  return hour > 12 ? evening : 1 - ramp(5.1 + group * 0.09, FADE, hour);
}

/** `hour` in 0..24. */
export function daylightAt(hour: number): Daylight {
  const next = Math.max(1, HOURS.findIndex(([from]) => from > hour));
  const [a, b] = [HOURS[next - 1], HOURS[next]];
  const t = (hour - a[0]) / (b[0] - a[0]);
  return {
    built: mixColor(a[1], b[1], t),
    ground: mixColor(a[2], b[2], t),
    water: mixColor(a[3], b[3], t),
    rock: mixColor(a[4], b[4], t),
    sky: mixColor(a[5], b[5], t),
    // In steps too small to be seen, or the sheet of the trees would be painted in almost every frame of a dusk.
    street: Math.round((a[6] + (b[6] - a[6]) * t) * 100) / 100,
    lamps: Array.from({ length: LAMP_GROUPS }, (_, group) => lampAt(group, hour)),
  };
}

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

/**
 * On the paper of signs and panels. It is read at every hour, so it takes less than a wall, and by night most of its light is that of a lamp.
 * In steps of 3 of 255, which cannot be seen: each one paints all panels again, some dozens in a dusk.
 */
export function onPaper({ built, street }: Daylight): number {
  const light = mixColor(0xffffff, mixColor(built, LAMPLIGHT, 0.6 * street), 0.8);
  return [16, 8, 0].reduce((sum, shift) => sum * 256 + 255 - 3 * Math.round((255 - ((light >> shift) & 255)) / 3), 0);
}

/** Behind the map: colours from the horizon down to the foot of the window, and what the shadow of the map leaves of them. */
export interface BackdropLight {
  top: number;
  middle: number;
  foot: number;
  shadow: number;
}

/** The horizon has the light that falls on buildings, on cream: rose in the evening. The foot is a deeper sky. */
const [HORIZON, DEEP] = [0xfff3e8, 0xd2dcea];
/** At noon, and at night, when hardly any light is left that the map could take. */
const SHADOW = { day: 0x8c9ab6, night: 0xb4b6cc } as const;

export const backdropAt = ({ sky, built, street }: Daylight): BackdropLight => ({
  top: mixColor(sky, times(HORIZON, built), 0.45),
  middle: sky,
  foot: times(sky, DEEP),
  shadow: mixColor(SHADOW.day, SHADOW.night, street),
});

/** The light that makes `to` out of `from`. It can only take away: a channel in which `to` has more stays as it is. */
export const lightBetween = (from: number, to: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum * 256 + Math.min(255, Math.round((255 * ((to >> shift) & 255)) / Math.max(1, (from >> shift) & 255))), 0);

/**
 * The light of the time of day as a picture of a few pixels. Every fill of a building is multiplied with one of them, so a new
 * light is a new picture and no new drawing: one pixel for what is built, one for plants on it, and one for each group of windows,
 * which goes from clear to white. Lit panes lie as fills of their own over the panes of the day.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { LAMP_GROUPS, NOON, isLeafy, type Daylight } from '../style/daylight';

const BUILT = 0;
const GROUND = 1;
const LAMPS = 2;
const COUNT = LAMPS + LAMP_GROUPS;

const pixels = new Uint8Array(COUNT * 4);
const texture = new Texture({
  source: new BufferImageSource({ resource: pixels, width: COUNT, height: 1, alphaMode: 'premultiplied-alpha', scaleMode: 'nearest', addressMode: 'repeat', autoGarbageCollect: false }),
});

/** So large that all of a building lies in the middle of one pixel. */
const SPREAD = 1e6;
const styles = Array.from({ length: COUNT }, (_, i) => ({
  texture,
  matrix: new Matrix(SPREAD, 0, 0, SPREAD, -(i + 0.5) * SPREAD, -0.5 * SPREAD),
  textureSpace: 'global' as const,
}));

/** For a fill or stroke that takes the light of the day. `onGround`: a park, whose stones lie in the light of the ground too. */
export const inDaylight = (color: number, onGround = false) => ({ color, ...styles[onGround || isLeafy(color) ? GROUND : BUILT] });
/** For one that is only there while the lamps of `group` are on. */
export const byLamp = (color: number, group: number) => ({ color, ...styles[LAMPS + group] });
export const isByLamp = ({ matrix }: { matrix?: Matrix | null }): boolean => styles.some((style, i) => i >= LAMPS && style.matrix === matrix);

export function showDaylight({ built, ground, lamps }: Daylight): void {
  [built, ground].forEach((light, i) => pixels.set([light >> 16, (light >> 8) & 255, light & 255, 255], i * 4));
  lamps.forEach((on, group) => pixels.fill(Math.round(on * 255), (LAMPS + group) * 4, (LAMPS + group + 1) * 4));
  texture.source.update();
}
showDaylight(NOON);

/**
 * Water by its depth: turquoise along the shore, deep blue in the middle of a lake or at sea. One soft picture with a few pixels
 * for each tile, and every shape of water on the ground is filled with its part of it. So the colour ends at the shore line, hills
 * and bridges hide it, and a new light or season paints this picture and draws no tile again.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { MAP_SIZES } from '../core/mapSizes';
import { SEA_LEVEL } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import { turnOf, type CityView } from './cityView';
import { noise } from './visuals/polygon/decorationPlacement';
import { mixColor, times, type Sheen } from './visuals/style/daylight';
import { DEEP, SHALLOW } from './visuals/style/groundColors';

/** Pixels for each tile along a side: with one, a round bay would have corners. */
const DENSE = 2;
/** Tiles from the shore: from there on water is as deep as it gets. */
export const DEEPEST = 5;
/** Tiles by which places differ, so that no band runs along a straight shore, and the open sea is not one flat blue. */
const UNEVEN = { by: 0.45, size: 4, salt: 12 } as const;

/**
 * Tiles from the shore line at each pixel of the turned map, 0 on land and at most a little over DEEPEST. Beyond the edge of the map
 * the water goes on. Pure.
 */
export function waterDepth(world: CityView): Float32Array {
  const terrain = world.getTerrain();
  const turn = turnOf(world);
  const [w, h] = [terrain.getWidth(), terrain.getHeight()];
  const [across, down] = [w * DENSE, h * DENSE];
  // The shore line runs through the corners that lie one tile before dry land.
  const reach = DEEPEST + 1;
  /** Squared tiles from each pixel's column to the next dry corner in each row of corners. */
  const inRow = new Float32Array(across * (h + 1)).fill(reach * reach);
  for (let vy = 0; vy <= h; vy++) for (let vx = 0; vx <= w; vx++) {
    if (terrain.getVertexHeight(vx, vy) <= SEA_LEVEL) continue;
    for (let i = Math.max(0, (vx - reach) * DENSE); i < Math.min(across, (vx + reach) * DENSE); i++) {
      const at = vy * across + i;
      inRow[at] = Math.min(inRow[at], (vx - (i + 0.5) / DENSE) ** 2);
    }
  }
  return Float32Array.from({ length: across * down }, (_, n) => {
    const [i, y] = [n % across, (Math.floor(n / across) + 0.5) / DENSE];
    let least = reach * reach;
    for (let vy = Math.max(0, Math.ceil(y - reach)); vy <= Math.min(h, y + reach); vy++) least = Math.min(least, inRow[vy * across + i] + (vy - y) ** 2);
    const away = Math.sqrt(least) - 1;
    if (away <= 0) return 0;
    const place = turn.place(turn.corePoint({ x: (i + 0.5) / DENSE, y }));
    return Math.max(0, away + (noise(place.x, place.y, UNEVEN.size, UNEVEN.salt) - 0.5) * 2 * UNEVEN.by);
  });
}

const ramp = (from: number, to: number, value: number): number => Math.min(1, Math.max(0, (value - from) / (to - from)));

const CLEAR: Sheen = { shore: 0, far: 0, cover: 0 };

/**
 * What lies over the water `away` tiles from the shore in `light`, that on water over that of the ground, with a low sun on it: a colour
 * and how much it covers. The dusk takes only brightness from the turquoise: without its blue it would be sand for who cannot tell red
 * from green. Pure.
 */
export function depthColor(away: number, light: number, sheen: Sheen = CLEAR): { color: number; cover: number } {
  const shallow = SHALLOW.cover * (1 - ramp(0, SHALLOW.to, away));
  const deep = DEEP.cover * ramp(DEEP.from, DEEPEST + UNEVEN.by, away);
  const cover = 1 - (1 - shallow) * (1 - deep);
  const brightness = (light >> 16) * 0x010101;
  const color = mixColor(times(SHALLOW.color, brightness), times(DEEP.color, light), cover === 0 ? 0 : deep / cover);
  // Less at the shore, which has to stay water at a glance.
  const far = ramp(0, 0.7 * DEEPEST, away);
  const mirrored = sheen.cover * (0.65 + 0.35 * far);
  const all = 1 - (1 - cover) * (1 - mirrored);
  return { color: mixColor(color, mixColor(sheen.shore, sheen.far, far), all === 0 ? 0 : mirrored / all), cover: all };
}

/** The low sun lies on the water in broad soft streaks across the picture, as wind leaves them: its cover comes in so many shares. */
const STREAKS = 8;
const STREAK = { along: 9, across: 1.1, least: 0.6, salt: 31 } as const;

/** One more pixel on every side: Pixi repeats every texture of a fill, so at the edge of the map it would take in some of the other edge. */
const RIM = 1;
const SIDE = MAP_SIZES.large * DENSE + 2 * RIM;
/** Shades from the shore to the deepest water: a new light is so many colours to work out, times the streaks, and not one for each pixel. */
const SHADES = 128;
const pixels = new Uint32Array(SIDE * SIDE);
/** All water of the map takes from it, and there is one map. */
const texture = new Texture({
  source: new BufferImageSource({ resource: new Uint8Array(pixels.buffer), width: SIDE, height: SIDE, alphaMode: 'premultiplied-alpha', scaleMode: 'linear', addressMode: 'repeat', autoGarbageCollect: false }),
});
/** Lays it on level ground, and water is always level. */
const matrix = new Matrix(32 / DENSE, 16 / DENSE, -32 / DENSE, 16 / DENSE).translate(0, -RIM * 32 / DENSE);

/** For a fill of water on the ground, over its picture. */
export const DEPTH_FILL = { texture, matrix, textureSpace: 'global' } as const;
/** Where in it a point of the map is, in tiles. */
export const depthUv = ({ x, y }: { x: number; y: number }): [number, number] => [(x * DENSE + RIM) / SIDE, (y * DENSE + RIM) / SIDE];

export class WaterDepth {
  private revision = -1;
  private paintedFor = '';
  private readonly shades = new Uint16Array(SIDE * SIDE);
  /** They stay where they are on the screen, whatever the land. */
  private readonly streaks = new Uint8Array(SIDE * SIDE);
  private streaksFor = '';

  /** `light`: the one on water, over that of the ground. `sheen`: the low sun on it. */
  render(world: CityView, light: number, sheen = CLEAR): void {
    const revision = world.getTerrainRevision();
    const paintedFor = `${revision} ${light} ${Object.values(sheen).join()}`;
    if (paintedFor === this.paintedFor) return;
    this.paintedFor = paintedFor;
    if (revision !== this.revision) {
      this.revision = revision;
      this.layStreaks(turnOf(world).began);
      const depth = waterDepth(world);
      const [across, down] = [world.getTerrain().getWidth() * DENSE, world.getTerrain().getHeight() * DENSE];
      const inside = (i: number, size: number) => Math.min(size - 1, Math.max(0, i - RIM));
      for (let j = 0, n = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, n++) {
        this.shades[n] = this.streaks[n] * SHADES + Math.round((depth[inside(j, down) * across + inside(i, across)] / (DEEPEST + UNEVEN.by)) * (SHADES - 1));
      }
    }
    const colors = new Uint8Array(STREAKS * SHADES * 4);
    for (let i = 0; i < SHADES; i++) {
      // Without the sun and with all of it. What a streak has of it lies between the two.
      const [clear, full] = [CLEAR, sheen].map((of) => {
        const { color, cover } = depthColor((i / (SHADES - 1)) * (DEEPEST + UNEVEN.by), light, of);
        return [color >> 16, (color >> 8) & 255, color & 255, 255].map((c) => c * cover);
      });
      for (let streak = 0; streak < STREAKS; streak++) {
        const share = STREAK.least + ((1 - STREAK.least) * streak) / (STREAKS - 1);
        for (let k = 0; k < 4; k++) colors[(streak * SHADES + i) * 4 + k] = Math.round(clear[k] + (full[k] - clear[k]) * share);
      }
    }
    const whole = new Uint32Array(colors.buffer);
    this.shades.forEach((shade, n) => { pixels[n] = whole[shade]; });
    texture.source.update();
  }

  private layStreaks({ x: x0, y: y0 }: TileCoord): void {
    if (this.streaksFor === `${x0} ${y0}`) return;
    this.streaksFor = `${x0} ${y0}`;
    for (let n = 0; n < SIDE * SIDE; n++) {
      const [x, y] = [(n % SIDE) / DENSE - x0, Math.floor(n / SIDE) / DENSE - y0];
      this.streaks[n] = Math.min(STREAKS - 1, noise((x - y) / STREAK.along + 100, (x + y) / STREAK.across, 1, STREAK.salt) * STREAKS);
    }
  }
}

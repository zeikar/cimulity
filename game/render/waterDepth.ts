/**
 * Water by its depth: turquoise along the shore, deep blue in the middle of a lake or at sea. One soft picture with a few pixels
 * for each tile, and every shape of water on the ground is filled with its part of it. So the colour ends at the shore line, hills
 * and bridges hide it, and a new light or season paints this picture and draws no tile again.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { MAP_SIZES } from '../core/mapSizes';
import { SEA_LEVEL } from '../core/Terrain';
import { turnOf, type CityView } from './cityView';
import { noise } from './visuals/polygon/decorationPlacement';
import { mixColor, times } from './visuals/style/daylight';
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
    const { x: coreX, y: coreY } = turn.corePoint({ x: (i + 0.5) / DENSE, y });
    return Math.max(0, away + (noise(coreX, coreY, UNEVEN.size, UNEVEN.salt) - 0.5) * 2 * UNEVEN.by);
  });
}

const ramp = (from: number, to: number, value: number): number => Math.min(1, Math.max(0, (value - from) / (to - from)));

/**
 * What lies over the water `away` tiles from the shore in `light`, that on water over that of the ground: a colour and how much it
 * covers. The dusk takes only brightness from the turquoise: without its blue it would be sand for who cannot tell red from green. Pure.
 */
export function depthColor(away: number, light: number): { color: number; cover: number } {
  const shallow = SHALLOW.cover * (1 - ramp(0, SHALLOW.to, away));
  const deep = DEEP.cover * ramp(DEEP.from, DEEPEST + UNEVEN.by, away);
  const cover = 1 - (1 - shallow) * (1 - deep);
  const brightness = (light >> 16) * 0x010101;
  return { color: mixColor(times(SHALLOW.color, brightness), times(DEEP.color, light), cover === 0 ? 0 : deep / cover), cover };
}

/** One more pixel on every side: Pixi repeats every texture of a fill, so at the edge of the map it would take in some of the other edge. */
const RIM = 1;
const SIDE = MAP_SIZES.large * DENSE + 2 * RIM;
/** Shades from the shore to the deepest water: a new light is so many colours to work out and not one for each pixel. */
const SHADES = 256;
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
  private readonly shades = new Uint8Array(SIDE * SIDE);

  /** `light`: the one on water, over that of the ground. */
  render(world: CityView, light: number): void {
    const revision = world.getTerrainRevision();
    const paintedFor = `${revision} ${light}`;
    if (paintedFor === this.paintedFor) return;
    this.paintedFor = paintedFor;
    if (revision !== this.revision) {
      this.revision = revision;
      const depth = waterDepth(world);
      const [across, down] = [world.getTerrain().getWidth() * DENSE, world.getTerrain().getHeight() * DENSE];
      const inside = (i: number, size: number) => Math.min(size - 1, Math.max(0, i - RIM));
      for (let j = 0, n = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, n++) {
        this.shades[n] = Math.round((depth[inside(j, down) * across + inside(i, across)] / (DEEPEST + UNEVEN.by)) * (SHADES - 1));
      }
    }
    const colors = new Uint8Array(SHADES * 4);
    for (let i = 0; i < SHADES; i++) {
      const { color, cover } = depthColor((i / (SHADES - 1)) * (DEEPEST + UNEVEN.by), light);
      colors.set([color >> 16, (color >> 8) & 255, color & 255, 255].map((c) => Math.round(c * cover)), i * 4);
    }
    const whole = new Uint32Array(colors.buffer);
    this.shades.forEach((shade, n) => { pixels[n] = whole[shade]; });
    texture.source.update();
  }
}

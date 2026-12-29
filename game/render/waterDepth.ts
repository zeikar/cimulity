/**
 * Water by its depth: turquoise along the shore, deep blue in the middle of a lake or at sea. One soft picture with a few pixels
 * for each tile, and every shape of water on the ground is filled with its part of it. So the colour ends at the shore line, hills
 * and bridges hide it, and a new light or season paints this picture and draws no tile again. In winter the ice of the lakes is in it, too.
 */

import { BufferImageSource, Matrix, Texture } from 'pixi.js';
import { MAP_SIZES } from '../core/mapSizes';
import { SEA_LEVEL } from '../core/Terrain';
import type { TileCoord } from '../types/coordinates';
import { turnOf, type CityView } from './cityView';
import { FREEZE, frozenCorners } from './frozenLakes';
import { noise } from './visuals/polygon/decorationPlacement';
import { mixColor, times, type Sheen } from './visuals/style/daylight';
import { COLD, DEEP, LAKE_ICE, SHALLOW } from './visuals/style/groundColors';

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

/** Tiles by which ice grows out from the shore while it gets thick. */
const ICE_EDGE = 0.9;
/** How fast it grows, in tiles for all of the winter. */
const GROWTH = (DEEPEST + UNEVEN.by + ICE_EDGE) / (FREEZE.to - FREEZE.from);
/** For each pixel of a tile: the corners of the tile and of those round it, from the nearest on. */
const NEAREST = Array.from({ length: DENSE * DENSE }, (_, n) => {
  const away = ([x, y]: readonly [number, number]) => Math.hypot(x - ((n % DENSE) + 0.5) / DENSE, y - (Math.floor(n / DENSE) + 0.5) / DENSE);
  return Array.from({ length: 16 }, (_, k) => [(k % 4) - 1, Math.floor(k / 4) - 1] as const).sort((a, b) => away(a) - away(b));
});
/** The share of the winter at which ice begins to cover each pixel of `depth`, first at the shore; 2 where water stays open. Pure. */
export function iceBegins(world: CityView, depth: Float32Array): Float32Array {
  const terrain = world.getTerrain();
  const frozen = frozenCorners(terrain);
  const [w, h] = [terrain.getWidth(), terrain.getHeight()];
  const begins = new Float32Array(depth.length).fill(2);
  const isOnMap = (vx: number, vy: number) => vx >= 0 && vy >= 0 && vx <= w && vy <= h;
  const isFrozen = (vx: number, vy: number) => isOnMap(vx, vy) && frozen[vy * (w + 1) + vx] === 1;
  const isWet = (vx: number, vy: number) => isOnMap(vx, vy) && terrain.getVertexHeight(vx, vy) <= SEA_LEVEL;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!NEAREST[0].some(([dx, dy]) => isFrozen(x + dx, y + dy))) continue;
    // The pixels beside a lake too, or a line of water would stay open along the shore. But on the other side of a beach there can be open water.
    NEAREST.forEach((corners, k) => {
      const nearest = corners.find(([dx, dy]) => isWet(x + dx, y + dy));
      if (nearest === undefined || !isFrozen(x + nearest[0], y + nearest[1])) return;
      const n = (y * DENSE + Math.floor(k / DENSE)) * w * DENSE + x * DENSE + (k % DENSE);
      begins[n] = FREEZE.from + depth[n] / GROWTH;
    });
  }
  return begins;
}

const ramp = (from: number, to: number, value: number): number => Math.min(1, Math.max(0, (value - from) / (to - from)));

const CLEAR: Sheen = { shore: 0, far: 0, cover: 0 };

/**
 * What lies over the water `away` tiles from the shore in `light`, that on water over that of the ground, with a low sun on it: a colour
 * and how much it covers. The dusk takes only brightness from the turquoise: without its blue it would be sand for who cannot tell red
 * from green. `winter`: how much of it is there. Pure.
 */
export function depthColor(away: number, light: number, sheen: Sheen = CLEAR, winter = 0): { color: number; cover: number } {
  const now = (summer: number, cold: number) => summer + (cold - summer) * winter;
  const shallow = now(SHALLOW.cover, COLD.shallow.cover) * (1 - ramp(0, now(SHALLOW.to, COLD.shallow.to), away));
  const deep = now(DEEP.cover, COLD.deep.cover) * ramp(now(DEEP.from, COLD.deep.from), DEEPEST + UNEVEN.by, away);
  const cover = 1 - (1 - shallow) * (1 - deep);
  const brightness = (light >> 16) * 0x010101;
  const color = mixColor(times(mixColor(SHALLOW.color, COLD.shallow.color, winter), brightness), times(mixColor(DEEP.color, COLD.deep.color, winter), light), cover === 0 ? 0 : deep / cover);
  // Less at the shore, which has to stay water at a glance.
  const far = ramp(0, 0.7 * DEEPEST, away);
  const mirrored = sheen.cover * (0.65 + 0.35 * far);
  const all = 1 - (1 - cover) * (1 - mirrored);
  return { color: mixColor(color, mixColor(sheen.shore, sheen.far, far), all === 0 ? 0 : mirrored / all), cover: all };
}

/** The low sun lies on the water in broad soft streaks across the picture, as wind leaves them: its cover comes in so many shares. */
const STREAKS = 8;
const STREAK = { along: 9, across: 1.1, least: 0.6, salt: 31 } as const;

/** Snow that the wind leaves on ice, along the same way: from which noise on, and from which it covers all. */
const DRIFT = { along: 3.4, across: 1.5, from: 0.3, to: 0.7, salt: 37 } as const;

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
  /** See `iceBegins`, and how much snow lies on it, 0..1. */
  private readonly begins = new Float32Array(SIDE * SIDE);
  private readonly drifts = new Float32Array(SIDE * SIDE);

  /** `light`: the one on water, over that of the ground. `sheen`: the low sun on it. `winter`: how much of it is there. */
  render(world: CityView, light: number, sheen = CLEAR, winter = 0): void {
    const revision = world.getTerrainRevision();
    const paintedFor = `${revision} ${light} ${winter} ${Object.values(sheen).join()}`;
    if (paintedFor === this.paintedFor) return;
    this.paintedFor = paintedFor;
    if (revision !== this.revision) {
      this.revision = revision;
      this.layStreaks(turnOf(world).began);
      const depth = waterDepth(world), begins = iceBegins(world, depth);
      const [across, down] = [world.getTerrain().getWidth() * DENSE, world.getTerrain().getHeight() * DENSE];
      const inside = (i: number, size: number) => Math.min(size - 1, Math.max(0, i - RIM));
      for (let j = 0, n = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, n++) {
        const at = inside(j, down) * across + inside(i, across);
        this.shades[n] = this.streaks[n] * SHADES + Math.round((depth[at] / (DEEPEST + UNEVEN.by)) * (SHADES - 1));
        this.begins[n] = begins[at];
      }
    }
    const colors = new Uint8Array(STREAKS * SHADES * 4);
    for (let i = 0; i < SHADES; i++) {
      // Without the sun and with all of it. What a streak has of it lies between the two.
      const [clear, full] = [CLEAR, sheen].map((of) => {
        const { color, cover } = depthColor((i / (SHADES - 1)) * (DEEPEST + UNEVEN.by), light, of, winter);
        return [color >> 16, (color >> 8) & 255, color & 255, 255].map((c) => c * cover);
      });
      for (let streak = 0; streak < STREAKS; streak++) {
        const share = STREAK.least + ((1 - STREAK.least) * streak) / (STREAKS - 1);
        for (let k = 0; k < 4; k++) colors[(streak * SHADES + i) * 4 + k] = Math.round(clear[k] + (full[k] - clear[k]) * share);
      }
    }
    const whole = new Uint32Array(colors.buffer);
    this.shades.forEach((shade, n) => { pixels[n] = whole[shade]; });
    if (winter > 0) this.freeze(winter);
    texture.source.update();
  }

  /** Snow lies on ice, so it has the light of the ground. */
  private freeze(winter: number): void {
    const parts = new Uint8Array(pixels.buffer);
    const [clear, snowy] = [LAKE_ICE.clear, LAKE_ICE.snow].map((color) => [color >> 16, (color >> 8) & 255, color & 255, 255]);
    this.begins.forEach((begin, n) => {
      if (begin >= winter) return;
      const ice = LAKE_ICE.cover * Math.min(1, ((winter - begin) * GROWTH) / ICE_EDGE);
      for (let k = 0; k < 4; k++) parts[n * 4 + k] = parts[n * 4 + k] * (1 - ice) + (clear[k] + (snowy[k] - clear[k]) * this.drifts[n]) * ice;
    });
  }

  private layStreaks({ x: x0, y: y0 }: TileCoord): void {
    if (this.streaksFor === `${x0} ${y0}`) return;
    this.streaksFor = `${x0} ${y0}`;
    for (let n = 0; n < SIDE * SIDE; n++) {
      const [x, y] = [(n % SIDE) / DENSE - x0, Math.floor(n / SIDE) / DENSE - y0];
      this.streaks[n] = Math.min(STREAKS - 1, noise((x - y) / STREAK.along + 100, (x + y) / STREAK.across, 1, STREAK.salt) * STREAKS);
      this.drifts[n] = ramp(DRIFT.from, DRIFT.to, noise((x - y) / DRIFT.along + 100, (x + y) / DRIFT.across, 1, DRIFT.salt));
    }
  }
}

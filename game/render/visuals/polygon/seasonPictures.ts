/**
 * The pictures of the seasons. Those of the summer are the textures of faceTexture.ts; the files of another season come before it is
 * first seen and stay. All ground of one kind shares one texture, so a season is another picture in it, and no tile is drawn again.
 */

import { Assets, type Texture } from 'pixi.js';
import { SEASON_FILES } from '../style/seasonGround';
import type { Season } from '../style/seasons';
import { decoHash } from './decorationPlacement';
import { SPRITE_OPTIONS, getBenchTexture, getDirtTexture, getFlowerbedTexture, getGrassTexture, getGroundSprite, getParkTexture, getRockTexture, getSandTexture, getTreeTexture, getYardPropsTexture, getYardTexture, showRock } from './faceTexture';

/** Ground, yards and what stands in them. */
const GROUNDS = {
  grass: getGrassTexture, park: getParkTexture, 'yard-residential': () => getYardTexture('residential'), 'yard-props': getYardPropsTexture,
  sand: getSandTexture, rock: getRockTexture, dirt: getDirtTexture, 'yard-commercial': () => getYardTexture('commercial'), 'yard-industrial': () => getYardTexture('industrial'),
} as const;
type Ground = keyof typeof GROUNDS;
export const GROUND_FILES = Object.keys(GROUNDS) as readonly Ground[];

const SPRITES = {
  'tree-0': () => getTreeTexture(0), 'tree-1': () => getTreeTexture(1), 'tree-2': () => getGroundSprite('tree-2'), 'tree-oak': () => getGroundSprite('tree-oak'), 'tree-birch': () => getGroundSprite('tree-birch'),
  'tree-poplar': () => getGroundSprite('tree-poplar'), 'tree-pine': () => getGroundSprite('tree-pine'), 'tree-willow': () => getGroundSprite('tree-willow'), 'wood-clump': () => getGroundSprite('wood-clump'), 'tree-street': () => getGroundSprite('tree-street'), bush: () => getGroundSprite('bush'),
  planter: () => getGroundSprite('planter'), reeds: () => getGroundSprite('reeds'), boulders: () => getGroundSprite('boulders'), bench: getBenchTexture, flowerbed: getFlowerbedTexture,
} as const;
export type SpriteFile = keyof typeof SPRITES;

const seasons = new Map<Season, ReadonlyMap<string, Texture>>([['summer', new Map()]]);
const loading = new Map<Season, Promise<void>>();

export const hasSeason = (season: Season): boolean => seasons.has(season);

/** Without its pictures a season does not come: the map keeps the look it has, and the next call tries again. */
export function loadSeason(season: Season): Promise<void> {
  if (season === 'summer' || typeof window === 'undefined') return Promise.resolve();
  const under = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/textures/${season}/`;
  let job = loading.get(season);
  if (!job) {
    job = Promise.all(SEASON_FILES[season].map(async (file) => [file, await Assets.load<Texture>({ src: `${under}${file}.png`, data: SPRITE_OPTIONS })] as const)).then(
      (files) => { seasons.set(season, new Map(files)); },
      (error) => { console.warn(`[seasonPictures] no pictures of ${season}`, error); loading.delete(season); },
    );
    loading.set(season, job);
  }
  return job;
}

export const getSeasonSprite = (season: Season, file: SpriteFile): Texture | null => seasons.get(season)?.get(file) ?? SPRITES[file]();
export const getFirLights = (): Texture | null => seasons.get('winter')?.get('fir-lights') ?? null;

/** The picture of the summer in each ground texture. */
const own = new Map<Ground, CanvasImageSource>();
const paints = new Map<Ground, CanvasRenderingContext2D>();
let layer: CanvasRenderingContext2D | null = null;
let mask: CanvasRenderingContext2D | null = null;

const MASK = 96;
/** Where snow lies first, 0..1: even noise that joins itself at the edges. In ranks, so that as much ground turns white in every second. */
const first = ((): Float32Array => {
  const noise = Array.from({ length: MASK * MASK }, (_, i) => {
    let sum = 0;
    for (const [cells, part] of [[6, 0.55], [14, 0.3], [32, 0.15]]) {
      const [u, v] = [((i % MASK) / MASK) * cells, (Math.floor(i / MASK) / MASK) * cells];
      const [gx, gy] = [Math.floor(u), Math.floor(v)];
      const at = (dx: number, dy: number) => (decoHash((gx + dx) % cells, (gy + dy) % cells, cells, 97) % 1000) / 999;
      const [tx, ty] = [u - gx, v - gy].map((k) => k * k * (3 - 2 * k));
      sum += part * ((at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty);
    }
    return sum;
  });
  const ranks = new Float32Array(noise.length);
  [...noise.keys()].sort((a, b) => noise[a] - noise[b]).forEach((i, rank) => { ranks[i] = rank / noise.length; });
  return ranks;
})();
/** Of the edge of a patch. */
const SOFT = 0.3;

const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;

function snowMask(share: number): HTMLCanvasElement {
  mask ??= canvasOf(MASK, MASK);
  const image = mask.createImageData(MASK, MASK);
  first.forEach((rank, i) => { image.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (share * (1 + SOFT) - rank) / SOFT)); });
  mask.putImageData(image, 0, 0);
  return mask.canvas;
}

/** Call it when the textures are loaded and before anything is painted into them: without the pictures of its season a city draws light on rock before the first `paintGround`. */
export function keepSummer(): void {
  for (const file of GROUND_FILES) {
    const texture = GROUNDS[file]();
    if (texture && !own.has(file)) own.set(file, texture.source.resource);
  }
}

/** Show `file` between two seasons. Snow comes and goes in patches, all else as an even change. */
export function paintGround(file: Ground, from: Season, to: Season, t: number): void {
  const source = GROUNDS[file]()?.source;
  const summer = own.get(file);
  if (!source || !summer) return;
  const picture = (season: Season): CanvasImageSource => seasons.get(season)?.get(file)?.source.resource ?? summer;
  // Rock has a light of its own, which has to be drawn into it.
  const show = (now: CanvasImageSource): void => {
    if (file === 'rock') return showRock(now);
    source.resource = now;
    source.update();
  };
  const [a, b] = [picture(from), picture(to)];
  if (a === b || t === 0) show(a);
  else {
    const { pixelWidth: width, pixelHeight: height } = source;
    let context = paints.get(file);
    if (!context) paints.set(file, (context = canvasOf(width, height)));
    // What the one gains the other loses: laid over it, the old one would stay round bushes whose new outline is smaller, until the end.
    context.globalCompositeOperation = 'copy';
    if (from === 'winter' || to === 'winter') {
      const [snow, other, share] = from === 'winter' ? [a, b, 1 - t] : [b, a, t];
      const lies = snowMask(share);
      layer ??= canvasOf(width, height);
      // It grows to the largest picture: what does not fit would turn all at once.
      if (layer.canvas.width < width) layer.canvas.width = width;
      if (layer.canvas.height < height) layer.canvas.height = height;
      layer.globalCompositeOperation = 'copy';
      layer.drawImage(lies, 0, 0, width, height);
      layer.globalCompositeOperation = 'source-in';
      layer.drawImage(snow, 0, 0);
      context.drawImage(other, 0, 0);
      context.globalCompositeOperation = 'destination-out';
      context.drawImage(lies, 0, 0, width, height);
      context.globalCompositeOperation = 'lighter';
      context.drawImage(layer.canvas, 0, 0, width, height, 0, 0, width, height);
    } else {
      context.globalAlpha = 1 - t;
      context.drawImage(a, 0, 0);
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = t;
      context.drawImage(b, 0, 0);
      context.globalAlpha = 1;
    }
    show(context.canvas);
  }
}

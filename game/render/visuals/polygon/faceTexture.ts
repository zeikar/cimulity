/**
 * Loads the ground, yard and decoration textures. Buildings are flat vector drawings and use none.
 */

import { Assets, Texture } from 'pixi.js';
import type { BuildingType } from '@/game/core/Building';
import { BRIGHTEST } from '../lighting';
import { greyOf } from '@/game/render/dataViewColors';
import { WATER_FRAMES, waterFrame } from '@/game/render/life/waterFrames';

// next.config sets basePath '/cimulity' in production; mirror it here via the
// inlined env var so runtime asset URLs resolve under GitHub Pages (Next does
// not rewrite raw string URLs the way it does for <Image>/<Link>).
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const GRASS_URL = `${BASE_PATH}/textures/grass.png`;
const WATER_URL = `${BASE_PATH}/textures/water.png`;
const ROAD_URL = `${BASE_PATH}/textures/road.png`;
const PARK_URL = `${BASE_PATH}/textures/park.png`;
const DIRT_URL = `${BASE_PATH}/textures/dirt.png`;
const SAND_URL = `${BASE_PATH}/textures/sand.png`;
const ROCK_URL = `${BASE_PATH}/textures/rock.png`;
const YARD_RESIDENTIAL_URL = `${BASE_PATH}/textures/yard-residential.png`;
const YARD_COMMERCIAL_URL = `${BASE_PATH}/textures/yard-commercial.png`;
const YARD_INDUSTRIAL_URL = `${BASE_PATH}/textures/yard-industrial.png`;
const TREE_0_URL = `${BASE_PATH}/textures/tree-0.png`;
const TREE_1_URL = `${BASE_PATH}/textures/tree-1.png`;
const BENCH_URL = `${BASE_PATH}/textures/bench.png`;
const FLOWERBED_URL = `${BASE_PATH}/textures/flowerbed.png`;

let grassTexture: Texture | null = null;
let waterTexture: Texture | null = null;
let roadTexture: Texture | null = null;
let parkTexture: Texture | null = null;
let dirtTexture: Texture | null = null;
let sandTexture: Texture | null = null;
let rockTexture: Texture | null = null;
let yardResidentialTexture: Texture | null = null;
let yardCommercialTexture: Texture | null = null;
let yardIndustrialTexture: Texture | null = null;
let tree0Texture: Texture | null = null;
let tree1Texture: Texture | null = null;
let benchTexture: Texture | null = null;
let flowerbedTexture: Texture | null = null;
/** Ground texture → the same one BRIGHTEST times as bright, for slopes in the light: a tint can only darken. */
const sunlit = new Map<Texture, Texture>();
/** Decoration texture → the same one without colour, for the data views. */
const grey = new Map<Texture, Texture>();
/** The water in motion, one picture for each step of the swell. */
let waterCanvases: HTMLCanvasElement[] = [];

function loadTexture(url: string): Promise<Texture | null> {
  // No asset loader without a browser (headless vitest mounts visuals directly).
  if (typeof window === 'undefined') return Promise.resolve(null);
  return Assets.load<Texture>(url)
    .then((t) => {
      t.source.scaleMode = 'nearest';
      t.source.wrapMode = 'repeat';
      return t;
    })
    .catch((err) => {
      console.warn(`[faceTexture] failed to load ${url}`, err);
      return null;
    });
}

/** The picture of `texture` after `change` has drawn on it, or null where a canvas cannot be used. */
function changedPicture({ source: { resource, width, height } }: Texture, change: (context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Not its `filter`: Safari has none on a canvas.
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(resource, 0, 0);
  change(context, canvas);
  return canvas;
}

function changedCopy(texture: Texture, change: Parameters<typeof changedPicture>[1]): Texture | null {
  const canvas = changedPicture(texture, change);
  if (!canvas) return null;
  const copy = Texture.from(canvas);
  copy.source.scaleMode = 'nearest';
  copy.source.wrapMode = 'repeat';
  return copy;
}

function addSunlit(texture: Texture): void {
  const copy = changedCopy(texture, (context) => {
    context.globalCompositeOperation = 'lighter';
    context.globalAlpha = BRIGHTEST - 1;
    context.drawImage(texture.source.resource, 0, 0);
  });
  if (copy) sunlit.set(texture, copy);
}

function addGrey(texture: Texture): void {
  const copy = changedCopy(texture, (context, { width, height }) => {
    const image = context.getImageData(0, 0, width, height);
    for (let i = 0; i < image.data.length; i += 4) {
      const [r, g, b] = image.data.subarray(i, i + 3);
      image.data.fill(greyOf((r << 16) | (g << 8) | b) & 0xff, i, i + 3);
    }
    context.putImageData(image, 0, 0);
  });
  if (copy) grey.set(texture, copy);
}

function drawWaterFrames(texture: Texture): HTMLCanvasElement[] {
  return Array.from({ length: WATER_FRAMES }, (_, frame) => changedPicture(texture, (context, { width, height }) => {
    const { data } = context.getImageData(0, 0, width, height);
    context.putImageData(new ImageData(waterFrame(data, width, height, frame), width, height), 0, 0);
  })).filter((canvas) => canvas !== null);
}

/** Put frame `frame` into the texture that all water shares, so no tile is drawn again. */
export function showWaterFrame(frame: number): void {
  const source = waterTexture?.source;
  const canvas = waterCanvases[frame];
  if (!source || !canvas || source.resource === canvas) return;
  source.resource = canvas;
  source.update();
}

/**
 * Call from PixiApp.init before the first render, so the first tiles drawn already have their
 * textures. Tiles fall back to a flat fill if a load fails.
 */
export async function preloadFaceTextures(): Promise<void> {
  const jobs: Promise<void>[] = [];
  jobs.push(loadTexture(GRASS_URL).then((t) => { grassTexture = t; }));
  jobs.push(loadTexture(WATER_URL).then((t) => { waterTexture = t; }));
  jobs.push(loadTexture(ROAD_URL).then((t) => { roadTexture = t; }));
  jobs.push(loadTexture(PARK_URL).then((t) => { parkTexture = t; }));
  jobs.push(loadTexture(DIRT_URL).then((t) => { dirtTexture = t; }));
  jobs.push(loadTexture(SAND_URL).then((t) => { sandTexture = t; }));
  jobs.push(loadTexture(ROCK_URL).then((t) => { rockTexture = t; }));
  jobs.push(loadTexture(YARD_RESIDENTIAL_URL).then((t) => { yardResidentialTexture = t; }));
  jobs.push(loadTexture(YARD_COMMERCIAL_URL).then((t) => { yardCommercialTexture = t; }));
  jobs.push(loadTexture(YARD_INDUSTRIAL_URL).then((t) => { yardIndustrialTexture = t; }));
  jobs.push(loadTexture(TREE_0_URL).then((t) => { tree0Texture = t; }));
  jobs.push(loadTexture(TREE_1_URL).then((t) => { tree1Texture = t; }));
  jobs.push(loadTexture(BENCH_URL).then((t) => { benchTexture = t; }));
  jobs.push(loadTexture(FLOWERBED_URL).then((t) => { flowerbedTexture = t; }));
  await Promise.all(jobs);
  // Only what can lie on a slope. A second city finds the same textures, already done.
  for (const texture of [grassTexture, roadTexture, dirtTexture, sandTexture, rockTexture]) {
    if (texture && !sunlit.has(texture)) addSunlit(texture);
  }
  for (const texture of [tree0Texture, tree1Texture, benchTexture, flowerbedTexture]) {
    if (texture && !grey.has(texture)) addGrey(texture);
  }
  if (waterTexture && waterCanvases.length === 0) waterCanvases = drawWaterFrames(waterTexture);
}

/** The texture without its colours, or as it is if it has no such copy. */
export function getGreyTexture(texture: Texture): Texture {
  return grey.get(texture) ?? texture;
}

/** The texture BRIGHTEST times as bright, or null if it has no such copy. */
export function getSunlitTexture(texture: Texture): Texture | null {
  return sunlit.get(texture) ?? null;
}

/** Grass terrain texture (COLOUR), or null until loaded (caller draws flat grass then). */
export function getGrassTexture(): Texture | null {
  return grassTexture;
}

/** Water terrain texture (COLOUR), or null until loaded (caller draws flat water then). */
export function getWaterTexture(): Texture | null {
  return waterTexture;
}

/** Road asphalt texture (opaque COLOUR), or null until loaded (caller draws flat-colour bands then). */
export function getRoadTexture(): Texture | null {
  return roadTexture;
}

/** Park lawn terrain texture (COLOUR), or null until loaded (caller draws flat park colour then). */
export function getParkTexture(): Texture | null {
  return parkTexture;
}

/** Bare dirt terrain texture (COLOUR), or null until loaded (caller draws flat dirt colour then). */
export function getDirtTexture(): Texture | null {
  return dirtTexture;
}

/** Sand terrain texture (COLOUR), or null until loaded / on failure (caller then
 *  falls through to the existing land/flat fill — there is no separate flat-sand fallback). */
export function getSandTexture(): Texture | null {
  return sandTexture;
}

/** Highland rock terrain texture (COLOUR), or null until loaded / on failure
 *  (caller then falls through to the existing land/flat fill — no flat-rock fallback). */
export function getRockTexture(): Texture | null {
  return rockTexture;
}

/** Per-type yard ground texture (COLOUR) displayed around zone buildings, or null until loaded (flat fallback). */
export function getYardTexture(type: BuildingType): Texture | null {
  switch (type) {
    case 'residential': return yardResidentialTexture;
    case 'commercial':  return yardCommercialTexture;
    case 'industrial':  return yardIndustrialTexture;
  }
}

/** Tree decoration texture (COLOUR+alpha), or null until loaded. variant 0 = round deciduous, 1 = conifer. */
export function getTreeTexture(variant: 0 | 1): Texture | null {
  return variant === 0 ? tree0Texture : tree1Texture;
}

/** Park bench decoration texture (COLOUR+alpha), or null until loaded. */
export function getBenchTexture(): Texture | null {
  return benchTexture;
}

/** Flowerbed decoration texture (COLOUR+alpha), or null until loaded. */
export function getFlowerbedTexture(): Texture | null {
  return flowerbedTexture;
}

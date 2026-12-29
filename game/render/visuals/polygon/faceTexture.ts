/**
 * Loads the ground, yard and decoration textures. Buildings are flat vector drawings and use none.
 */

import { Assets, BufferImageSource, CanvasSource, Rectangle, Texture, type GraphicsContext } from 'pixi.js';
import type { BuildingType } from '@/game/core/Building';
import type { ScreenCoord } from '@/game/types/coordinates';
import { greyOf } from '@/game/render/dataViewColors';
import { WATER_FRAMES, waterFrame } from '@/game/render/life/waterFrames';
import { BRIGHTEST, DARKEST } from '../lighting';
import { NOON, type Daylight } from '../style/daylight';
import { SLOPE } from '../style/groundColors';
import { decoHash } from './decorationPlacement';
import { deeperShade } from './slopeShade';
import { PROP_FRAMES, PROP_SCALE, type Prop } from './yardPropFrames';

// next.config sets basePath '/cimulity' in production; mirror it here via the
// inlined env var so runtime asset URLs resolve under GitHub Pages (Next does
// not rewrite raw string URLs the way it does for <Image>/<Link>).
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const GRASS_URL = `${BASE_PATH}/textures/grass.png`;
const WATER_URL = `${BASE_PATH}/textures/water.png`;
const PARK_URL = `${BASE_PATH}/textures/park.png`;
const DIRT_URL = `${BASE_PATH}/textures/dirt.png`;
const SAND_URL = `${BASE_PATH}/textures/sand.png`;
const ROCK_URL = `${BASE_PATH}/textures/rock.png`;
const PLOT_URL = `${BASE_PATH}/textures/plot.png`;
const YARD_RESIDENTIAL_URL = `${BASE_PATH}/textures/yard-residential.png`;
const YARD_COMMERCIAL_URL = `${BASE_PATH}/textures/yard-commercial.png`;
const YARD_INDUSTRIAL_URL = `${BASE_PATH}/textures/yard-industrial.png`;
const TREE_0_URL = `${BASE_PATH}/textures/tree-0.png`;
const TREE_1_URL = `${BASE_PATH}/textures/tree-1.png`;
const BENCH_URL = `${BASE_PATH}/textures/bench.png`;
/** Decorations of the ground without a getter of their own. */
const GROUND_SPRITES = ['tree-2', 'tree-oak', 'tree-birch', 'tree-poplar', 'tree-pine', 'tree-willow', 'wood-clump', 'bush', 'tree-street', 'planter', 'boulders', 'reeds', 'lamp'] as const;
export type GroundSprite = (typeof GROUND_SPRITES)[number];
const groundSprites = new Map<GroundSprite, Texture>();
/** What stands on verges and in yards, all in one picture. */
const YARD_PROPS_URL = `${BASE_PATH}/textures/yard-props.png`;
const yardProps = new Map<Prop, Texture>();

let grassTexture: Texture | null = null;
let waterTexture: Texture | null = null;
let parkTexture: Texture | null = null;
let dirtTexture: Texture | null = null;
let sandTexture: Texture | null = null;
let rockTexture: Texture | null = null;
let plotTexture: Texture | null = null;
let yardResidentialTexture: Texture | null = null;
let yardCommercialTexture: Texture | null = null;
let yardIndustrialTexture: Texture | null = null;
let tree0Texture: Texture | null = null;
let tree1Texture: Texture | null = null;
let benchTexture: Texture | null = null;
/** A strip that runs from the darkest slope to the brightest, clear in the middle, to be laid over ground of any colour. */
const shades = new Map<keyof typeof SLOPE, Texture>();
/** Pixels of the strip. Both ends stay even for a while: Pixi repeats every texture of a fill, so at an edge the darkest light would take in some of the brightest. */
export const SHADE = { length: 128, width: 64, end: 16 } as const;
let glowTexture: Texture | null = null;
/** The same as strong as the street lamps are, 0..1. */
let lampGlowTexture: Texture | null = null;
let lampStrength = 0;
const GLOW = { color: [255, 178, 84], cover: 0.4, size: 64 } as const;
/** Decoration texture → the same one without colour, for the data views. */
const grey = new Map<Texture, Texture>();
/** The water in motion, one picture for each step of the swell. */
let waterCanvases: HTMLCanvasElement[] = [];
/** The picture that all water, all rock or all empty zones share, as it is by day; the light on it; and it drawn in that light. By day the picture itself is on the map. */
interface OwnLight {
  picture: CanvasImageSource | null;
  light: number;
  lit: CanvasRenderingContext2D | null;
}
/** Its picture is the step of the swell on the map now. */
const water: OwnLight = { picture: null, light: 0xffffff, lit: null };
const rock: OwnLight = { picture: null, light: 0xffffff, lit: null };
const plot: OwnLight = { picture: null, light: 0xffffff, lit: null };
/** Shade and sun on grass in this season, and how much deeper the shade is at this hour. */
let grassShade: { shade: number; sun: number } = SLOPE.grass;
let deeper = 1;

/** Smooth at every zoom: the pictures are drawn for zoom 2 and get smaller copies of themselves for the zooms below. */
const SMOOTH = { scaleMode: 'linear', autoGenerateMipmaps: true, maxAnisotropy: 4 } as const;
/** Pixels of a decoration sprite per world px. */
const SPRITE_RESOLUTION = 3;
/** Of the pictures of a season: those of the ground are only painted from, on the textures below. */
export const SPRITE_OPTIONS = { ...SMOOTH, resolution: SPRITE_RESOLUTION, addressMode: 'clamp-to-edge' } as const;

function loadTexture(url: string, resolution = 1): Promise<Texture | null> {
  // No asset loader without a browser (headless vitest mounts visuals directly).
  if (typeof window === 'undefined') return Promise.resolve(null);
  return Assets.load<Texture>({ src: url, data: { ...SMOOTH, resolution, addressMode: resolution === 1 ? 'repeat' : 'clamp-to-edge' } })
    .then((texture) => {
      // Pixi leaves its listener on a picture that it throws away after a minute unused. In the next city, whose renderer is another,
      // the first new light on that picture would call the dead one and end the ticker. In `data` it has no effect.
      texture.source.autoGarbageCollect = false;
      return texture;
    })
    .catch((err) => {
      console.warn(`[faceTexture] failed to load ${url}`, err);
      return null;
    });
}

/** Each draws one of the pictures below again. */
const changes: (() => void)[] = [];

/** The picture of `texture` after `change` has drawn on it, or null where a canvas cannot be used. */
function changedPicture({ source: { resource, pixelWidth: width, pixelHeight: height } }: Texture, change: (context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Not its `filter`: Safari has none on a canvas.
  const context = canvas.getContext('2d');
  if (!context) return null;
  const draw = () => {
    context.globalCompositeOperation = 'copy';
    context.drawImage(resource, 0, 0);
    change(context, canvas);
  };
  draw();
  changes.push(draw);
  // With no map there is nobody to call `repaintPictures`, and the pictures wait for the next one.
  canvas.addEventListener('contextrestored', draw);
  return canvas;
}

/**
 * Call it when the browser gives the graphics context back: a reset of its graphics process empties every canvas too, also one in
 * main memory. Water, rock and empty zones are then in the light of the day, until `showOwnLights` brings another one.
 */
export function repaintPictures(): void {
  for (const draw of changes) draw();
  showOwnLights(NOON);
}

function changedCopy(texture: Texture, change: Parameters<typeof changedPicture>[1]): Texture | null {
  const canvas = changedPicture(texture, change);
  if (!canvas) return null;
  const { resolution, addressMode } = texture.source;
  return new Texture({ source: new CanvasSource({ ...SMOOTH, resource: canvas, resolution, addressMode }) });
}

function drawShade(kind: keyof typeof SLOPE, { shade, sun }: { shade: number; sun: number }): Uint8Array<ArrayBuffer> {
  const { length, width } = SHADE;
  const { strength } = SLOPE[kind];
  const resource = new Uint8Array(length * width * 4);
  for (let i = 0; i < length; i++) {
    const light = lightAt(i + 0.5);
    const color = light < 1 ? shade : sun;
    const alpha = light < 1 ? Math.min(1, (1 - light) * strength[0] * (kind === 'grass' ? deeper : 1)) : (light - 1) * strength[1];
    const rgba = [((color >> 16) & 255) * alpha, ((color >> 8) & 255) * alpha, (color & 255) * alpha, 255 * alpha];
    // Half of the pixels rounded up and half down: with whole steps, a run this soft shows as fine parallel lines.
    for (let j = 0; j < width; j++) rgba.forEach((value, k) => { resource[(j * length + i) * 4 + k] = Math.floor(value + (decoHash(i, j, k, 71) % 1000) / 1000); });
  }
  return resource;
}

/** Shade and sun on grass in the colours of a season. */
export function showGrassShade(colors: { shade: number; sun: number }): void {
  grassShade = colors;
  const source = shades.get('grass')?.source;
  if (!source) return;
  source.resource = drawShade('grass', colors);
  source.update();
}

/**
 * The light of a lamp in the evening, soft from the middle to the rim. It covers less than it shines, so it brightens what lies
 * below without a blend mode of its own, which would end Pixi's batch at every lamp.
 */
export function getGlowTexture(): Texture {
  return (glowTexture ??= newGlow(1));
}

/** For a light that is part of a drawing: it comes and goes with the street lamps by itself. */
export function getLampGlowTexture(): Texture {
  return (lampGlowTexture ??= newGlow(lampStrength));
}

function newGlow(strength: number): Texture {
  const { size } = GLOW;
  return new Texture({ source: new BufferImageSource({ resource: drawGlow(strength), width: size, height: size, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }) });
}

function drawGlow(strength: number): Uint8Array<ArrayBuffer> {
  const { size } = GLOW;
  const resource = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const light = strength * Math.max(0, 1 - Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2)) ** 2;
    [...GLOW.color, 255 * GLOW.cover].forEach((value, k) => { resource[(y * size + x) * 4 + k] = value * light; });
  }
  return resource;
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
  const canvas = waterCanvases[frame];
  if (!canvas || water.picture === canvas) return;
  water.picture = canvas;
  paintLit(waterTexture, water);
}

/** The same for a new light on water, rock and empty zones, for the shade of slopes and for lamps in drawings. */
export function showOwnLights({ water: onWater, rock: onRock, plot: onPlot, street }: Pick<Daylight, 'water' | 'rock' | 'plot' | 'street'>): void {
  if (deeper !== deeperShade(street)) {
    deeper = deeperShade(street);
    showGrassShade(grassShade);
  }
  if (lampStrength !== street) {
    lampStrength = street;
    if (lampGlowTexture) {
      lampGlowTexture.source.resource = drawGlow(street);
      lampGlowTexture.source.update();
    }
  }
  for (const [texture, own, light] of [[waterTexture, water, onWater], [rockTexture, rock, onRock], [plotTexture, plot, onPlot]] as const) {
    if (light === own.light) continue;
    own.light = light;
    paintLit(texture, own);
  }
}

/** The picture of a season on all rock. */
export function showRock(picture: CanvasImageSource): void {
  rock.picture = picture;
  paintLit(rockTexture, rock);
}

function paintLit(texture: Texture | null, own: OwnLight): void {
  if (!texture || !own.picture) return;
  const { source } = texture;
  if (own.light === 0xffffff) source.resource = own.picture;
  else {
    const { pixelWidth: width, pixelHeight: height } = source;
    own.lit ??= Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
    if (!own.lit) return;
    own.lit.globalCompositeOperation = 'copy';
    own.lit.drawImage(own.picture, 0, 0);
    own.lit.globalCompositeOperation = 'multiply';
    own.lit.fillStyle = `#${own.light.toString(16).padStart(6, '0')}`;
    own.lit.fillRect(0, 0, width, height);
    source.resource = own.lit.canvas;
  }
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
  jobs.push(loadTexture(PARK_URL).then((t) => { parkTexture = t; }));
  jobs.push(loadTexture(DIRT_URL).then((t) => { dirtTexture = t; }));
  jobs.push(loadTexture(SAND_URL).then((t) => { sandTexture = t; }));
  jobs.push(loadTexture(ROCK_URL).then((t) => { rockTexture = t; }));
  jobs.push(loadTexture(PLOT_URL).then((t) => { plotTexture = t; }));
  jobs.push(loadTexture(YARD_RESIDENTIAL_URL).then((t) => { yardResidentialTexture = t; }));
  jobs.push(loadTexture(YARD_COMMERCIAL_URL).then((t) => { yardCommercialTexture = t; }));
  jobs.push(loadTexture(YARD_INDUSTRIAL_URL).then((t) => { yardIndustrialTexture = t; }));
  jobs.push(loadTexture(TREE_0_URL, SPRITE_RESOLUTION).then((t) => { tree0Texture = t; }));
  jobs.push(loadTexture(TREE_1_URL, SPRITE_RESOLUTION).then((t) => { tree1Texture = t; }));
  jobs.push(loadTexture(BENCH_URL, SPRITE_RESOLUTION).then((t) => { benchTexture = t; }));
  for (const name of GROUND_SPRITES) jobs.push(loadTexture(`${BASE_PATH}/textures/${name}.png`, SPRITE_RESOLUTION).then((t) => { if (t) groundSprites.set(name, t); }));
  jobs.push(loadTexture(YARD_PROPS_URL).then((t) => {
    if (t) for (const [prop, [x, y, w, h]] of Object.entries(PROP_FRAMES)) yardProps.set(prop as Prop, new Texture({ source: t.source, frame: new Rectangle(x, y, w, h) }));
  }));
  await Promise.all(jobs);
  // A second city finds these already done.
  for (const kind of ['grass', 'neutral'] as const) {
    if (!shades.has(kind) && typeof document !== 'undefined') {
      const resource = drawShade(kind, SLOPE[kind]);
      shades.set(kind, new Texture({ source: new BufferImageSource({ resource, width: SHADE.length, height: SHADE.width, alphaMode: 'premultiplied-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge' }) }));
    }
  }
  for (const texture of [tree0Texture, tree1Texture, benchTexture, ...groundSprites.values()]) {
    if (texture && !grey.has(texture)) addGrey(texture);
  }
  if (waterTexture && waterCanvases.length === 0) {
    waterCanvases = drawWaterFrames(waterTexture);
    water.picture = waterCanvases[0] ?? null;
  }
  rock.picture ??= rockTexture?.source.resource ?? null;
  plot.picture ??= plotTexture?.source.resource ?? null;
}

/** Draws a thing of yard-props.png with its place on the ground at `at`: four points. */
export function drawYardProp(gfx: GraphicsContext, prop: Prop, at: ScreenCoord): void {
  const texture = yardProps.get(prop);
  if (!texture) return;
  const [, , w, h, left, top] = PROP_FRAMES[prop];
  gfx.texture(texture, 0xffffff, at.x + left / PROP_SCALE, at.y + top / PROP_SCALE, w / PROP_SCALE, h / PROP_SCALE);
}

/** The texture without its colours, or as it is if it has no such copy. */
export function getGreyTexture(texture: Texture): Texture {
  return grey.get(texture) ?? texture;
}

/** Shade and sun to lay over ground on a slope, or null without a canvas. */
export function getShadeTexture(kind: keyof typeof SLOPE): Texture | null {
  return shades.get(kind) ?? null;
}

/** Where on that strip a brightness is, in its pixels. */
export function shadeAt(light: number): number {
  return SHADE.end + ((light - DARKEST) / (BRIGHTEST - DARKEST)) * (SHADE.length - 2 * SHADE.end);
}

/** The other way round. */
export function lightAt(u: number): number {
  const light = DARKEST + ((u - SHADE.end) / (SHADE.length - 2 * SHADE.end)) * (BRIGHTEST - DARKEST);
  return Math.min(BRIGHTEST, Math.max(DARKEST, light));
}

/** Grass terrain texture (COLOUR), or null until loaded (caller draws flat grass then). */
export function getGrassTexture(): Texture | null {
  return grassTexture;
}

/** Water terrain texture (COLOUR), or null until loaded (caller draws flat water then). */
export function getWaterTexture(): Texture | null {
  return waterTexture;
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

/** Ground of an empty zone, near white for the tint of its type, or null until loaded (flat fallback). */
export function getPlotTexture(): Texture | null {
  return plotTexture;
}

/** Per-type yard ground texture (COLOUR) displayed around zone buildings, or null until loaded (flat fallback). */
export function getYardTexture(type: BuildingType): Texture | null {
  switch (type) {
    case 'residential': return yardResidentialTexture;
    case 'commercial':  return yardCommercialTexture;
    case 'industrial':  return yardIndustrialTexture;
  }
}

/** The sheet of what stands in yards, or null until loaded. */
export function getYardPropsTexture(): Texture | null {
  return yardProps.values().next().value ?? null;
}

/** Tree decoration texture (COLOUR+alpha), or null until loaded. variant 0 = a round crown, 1 = a tall one. */
export function getTreeTexture(variant: 0 | 1): Texture | null {
  return variant === 0 ? tree0Texture : tree1Texture;
}

/** A tree without blossom, a bush, or what stands on pavements and beaches (COLOUR+alpha), or null until loaded. */
export function getGroundSprite(name: GroundSprite): Texture | null {
  return groundSprites.get(name) ?? null;
}

/** Park bench decoration texture (COLOUR+alpha), or null until loaded. */
export function getBenchTexture(): Texture | null {
  return benchTexture;
}

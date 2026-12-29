/**
 * The lit city in the water at night: below every building with power near a shore its lamps lie on the water as a soft trail that
 * breaks up towards the viewer. One mesh over the ground, below buildings, jetties and ships. The deck of a bridge is part of the
 * ground, so trails end before it. By day nothing is worked out but their picture.
 */

import { BufferImageSource, Texture, type Container, type Mesh } from 'pixi.js';
import type { Rect } from '../core/buildingFootprint';
import { hasPowerBeside, isBuildingPowered } from '../core/PowerMap';
import { structureFootprintSize, type StructureType } from '../core/StructureMap';
import { ELEVATION_HEIGHT, SEA_LEVEL } from '../core/Terrain';
import { TileType } from '../core/Tile';
import type { ScreenCoord } from '../types/coordinates';
import { turnOf, type CityView } from './cityView';
import { ISO_CONFIG, tileToScreen } from './IsoTransform';
import { destroyQuadMesh, quadMesh, type Quad } from './quadMesh';
import { towerForms } from './towerForms';
import { hash01 } from './visuals/polygon/buildingKit';
import { lamplightOf, silhouetteTopPx, zoneLookOf } from './visuals/polygon/zoneBuildings';
import { FUSION } from './visuals/style/buildingColors';
import { LAMPLIGHT, LAMPLIGHTS, times } from './visuals/style/daylight';

/** The light of a lamp on the water. */
export interface Trail {
  /** The middle of its upper end, in world px. */
  x: number;
  y: number;
  length: number;
  /** 0..1 */
  strength: number;
  color: number;
}

/** Tiles from one trail to the next across the picture. Every fourth place has none, nor has this share of the others, or they would stand like the teeth of a comb. */
const APART = 0.5;
const GAPS = 0.2;
/** Tiles down the picture from the foot of a building within which it reaches the water; a tower reaches farther. */
const REACH = 4;
const STEP = 0.25;
/** Tiles from the middle of a trail to its sides, which have to lie on water too. */
const SIDE = 0.25;
/** Height between the corners of a tile up to which it is under water: the drawn shore cuts off the corner of a cape. */
const WET = 0.07;
/** Tiles by which the deck of a bridge hides the water behind it, and a little air. */
const DECK = 0.5;
const [SHORTEST, LONGEST] = [12, 120];
/** Structures without windows. */
const DARK: ReadonlySet<StructureType> = new Set<StructureType>(['park', 'water_tower', 'wind_turbine', 'solar_farm']);
/** Of the others: px of a common one and of the Sky Tower. */
const [STRUCTURE_TOP, SKY_TOWER_TOP] = [40, 424];

/** Everything with lamps that are on: where it stands, how high it is in px, their colour, and how a building looks. */
export function* litCity(city: CityView): Generator<{ rect: Rect; top: number; color: number; look?: ReturnType<typeof zoneLookOf> }> {
  const power = city.getPowerMap();
  const forms = towerForms(city);
  for (const building of city.getMap().getBuildings().iterBuildings()) {
    const { id, type, level, density, structureRect, frontage, abandoned } = building;
    if (abandoned || level === 0 || !isBuildingPowered(building, power)) continue;
    const look = zoneLookOf({ id, type, level, density, structureRect, frontage, turn: turnOf(city), form: forms.get(id) });
    yield { rect: structureRect, top: silhouetteTopPx(look), color: lamplightOf(look), look };
  }
  for (const { type, anchor } of city.getStructureMap().iterStructures()) {
    const rect = { ...anchor, ...structureFootprintSize(type) };
    if (!DARK.has(type) && hasPowerBeside(power, rect)) yield { rect, top: type === 'sky_tower' ? SKY_TOWER_TOP : STRUCTURE_TOP, color: type === 'fusion_plant' ? FUSION.glow : LAMPLIGHT };
  }
}

/** All trails of the city, one at a place: that of the building which is mirrored there most. Pure. */
export function trailsOf(city: CityView): Trail[] {
  const terrain = city.getTerrain();
  const [w, h] = [terrain.getWidth(), terrain.getHeight()];
  const heights = Uint8Array.from({ length: (w + 1) * (h + 1) }, (_, i) => terrain.getVertexHeight(i % (w + 1), Math.floor(i / (w + 1))));
  const heightAt = (x: number, y: number): number => {
    const [u, v, i] = [x % 1, y % 1, Math.floor(y) * (w + 1) + Math.floor(x)];
    return (heights[i] * (1 - u) + heights[i + 1] * u) * (1 - v) + (heights[i + w + 1] * (1 - u) + heights[i + w + 2] * u) * v;
  };
  const isRoad = (x: number, y: number) => city.getMap().getTile(Math.floor(x), Math.floor(y))?.type === TileType.ROAD;
  /** Is there water at a point of the map, and no bridge between it and the viewer? */
  const isOpen = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && heightAt(x, y) <= SEA_LEVEL + WET && !isRoad(x, y) && !isRoad(x + DECK, y + DECK);
  /** Is there room for a trail, and no hill before it? */
  const isSeen = (x: number, y: number): boolean => {
    if (!isOpen(x, y) || !isOpen(x + SIDE, y - SIDE) || !isOpen(x - SIDE, y + SIDE)) return false;
    for (let k = 1; k <= 2; k++) if (x + k < w && y + k < h && terrain.getRenderHeight(Math.floor(x + k), Math.floor(y + k)) * ELEVATION_HEIGHT > k * ISO_CONFIG.TILE_HEIGHT) return false;
    return true;
  };

  // Which trails there are and what they look like, by the columns and rows of the map that the city began on.
  const { began } = turnOf(city);
  const firstColumn = (began.x - began.y) / APART;
  const found = new Map<string, Trail>();
  for (const { rect, top, color } of litCity(city)) {
    const [right, front] = [rect.x + rect.w, rect.y + rect.h];
    const reach = REACH + top / 40;
    for (let column = Math.ceil((rect.x - front) / APART); column * APART < right - rect.y; column++) {
      const across = column * APART;
      // From the foot of the wall in this column straight down the picture to the water.
      let start = Math.min(right, across + front);
      const end = start + reach;
      while (start <= end && !isSeen(start, start - across)) start += STEP;
      if (start > end) continue;
      const strength = (end - start + 1) / (reach + 1);
      const place = Math.round((start - began.x) / STEP);
      const own = column - firstColumn;
      const roll = hash01(own, place, 7);
      const key = `${column} ${place}`;
      if (own % 4 === 0 || roll < GAPS || (found.get(key)?.strength ?? 0) >= strength) continue;

      const wanted = Math.min(LONGEST, 36 + top * 0.45) * (0.5 + 0.5 * strength) * (0.55 + 0.6 * roll);
      let length = 0;
      for (let far = start + STEP; length < wanted && isSeen(far, far - across); far += STEP) length += STEP * ISO_CONFIG.TILE_HEIGHT;
      if (length < SHORTEST) continue;
      const at = tileToScreen({ x: start, y: start - across });
      found.set(key, { x: at.x + (hash01(own, 5) - 0.5) * 14, y: at.y, length: Math.min(wanted, length), strength, color });
    }
  }
  return [...found.values()];
}

const TONES: readonly number[] = [...new Set([LAMPLIGHT, FUSION.glow, ...Object.values(LAMPLIGHTS).flat()])];
/** Pictures of a trail, the weak ones first: broken into fewer and paler glints. */
const LOOKS = 6;
const CELL = { w: 32, h: 96 } as const;
/** World px across a picture; most of it is a faint shine round the glints. */
const WIDTH = 30;
/** As the glow of the streets, light covers less than it shines. */
const COVER = 0.85;

/** 0..1 at each pixel of one look: glints that narrow and drift apart down the trail, in a shine that fades. */
export function trailPicture(look: number): Float32Array {
  const strength = 0.65 + 0.35 * (look / (LOOKS - 1));
  const glints: { y: number; x: number; w: number; h: number; light: number }[] = [];
  for (let y = 0.1, i = 0; y < 0.95; i++) {
    const roll = (salt: number) => hash01(look, i, salt);
    glints.push({ y, x: (roll(1) - 0.5) * (0.3 + 0.7 * y), w: (0.55 - 0.3 * y) * (0.6 + 0.6 * roll(2)), h: 0.026 + 0.012 * roll(3), light: (0.3 + 0.3 * y) * (1 - y) ** 0.5 * (0.4 + 0.6 * roll(4)) });
    y += 0.06 + 0.05 * y + 0.09 * roll(5);
  }
  const picture = new Float32Array(CELL.w * CELL.h);
  for (let row = 0; row < CELL.h; row++) {
    const y = (row + 0.5) / CELL.h;
    // Only those that are seen in this row: every city waits for this picture.
    const near = glints.filter((g) => Math.abs(y - g.y) < 2.5 * g.h);
    const sway = 0.07 * Math.sin(y * 9 + look) + 0.05 * Math.sin(y * 23 + 2 * look);
    const fade = 0.85 * Math.min(1, y / 0.12) * (1 - y) ** 1.25;
    for (let column = 0; column < CELL.w; column++) {
      const x = ((column + 0.5) / CELL.w) * 2 - 1;
      const shine = fade * Math.exp(-(((x - sway) / (0.4 - 0.14 * y)) ** 2)) * (0.82 + 0.18 * Math.sin(y * 31 + 3 * look + 2 * x));
      const light = near.reduce((sum, g) => sum + g.light * Math.exp(-(((x - g.x) / g.w) ** 2) - ((y - g.y) / g.h) ** 2), shine);
      // Nothing at the edges, or they would be seen as those of a card.
      picture[row * CELL.w + column] = Math.min(1, light) * strength * (1 - x ** 4) * Math.min(1, (1 - y) / 0.08);
    }
  }
  return picture;
}

let picture: Texture | null = null;
/** Every look in every tone. The tone is deeper than that of the lamp: over blue a pale yellow is a dull green. */
function trailTexture(): Texture {
  if (picture) return picture;
  const [width, height] = [CELL.w * LOOKS, CELL.h * TONES.length];
  const pixels = new Uint8Array(width * height * 4);
  const deep = TONES.map((tone) => times(times(tone, tone), 0xfff0e0)).map((color) => [color >> 16, (color >> 8) & 255, color & 255, 255 * COVER]);
  for (let look = 0; look < LOOKS; look++) trailPicture(look).forEach((light, i) => {
    for (let row = 0; row < TONES.length; row++) {
      const at = ((row * CELL.h + Math.floor(i / CELL.w)) * width + look * CELL.w + (i % CELL.w)) * 4;
      for (let channel = 0; channel < 4; channel++) pixels[at + channel] = Math.round(deep[row][channel] * light);
    }
  });
  return (picture = new Texture({ source: new BufferImageSource({ resource: pixels, width, height, alphaMode: 'premultiplied-alpha', scaleMode: 'linear', autoGenerateMipmaps: true, autoGarbageCollect: false }) }));
}

export class WaterLight {
  private mesh: Mesh | null = null;
  private drawnFor = '';

  constructor(private readonly container: Container) {
    // While the city loads: in the first dusk it would hold up a frame.
    trailTexture();
  }

  /** `revision` of the city, and the `strength` of the light in 0..1. */
  render(city: CityView, revision: number, strength: number): void {
    if (this.mesh) this.mesh.visible = strength > 0;
    if (strength === 0) return;
    const drawnFor = `${revision} ${city.getTerrainRevision()}`;
    if (drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      this.lay(trailsOf(city), tileToScreen(turnOf(city).began));
    }
    if (this.mesh) this.mesh.alpha = strength;
  }

  private lay(trails: readonly Trail[], began: ScreenCoord): void {
    this.destroy();
    if (trails.length === 0) return;
    const quads = trails.map(({ x, y, length }): Quad => {
      const [left, right, foot] = [x - WIDTH / 2, x + WIDTH / 2, y + length];
      return [{ x: left, y }, { x: right, y }, { x: right, y: foot }, { x: left, y: foot }];
    });
    const uvs = new Float32Array(trails.flatMap(({ x, y, strength, color }) => {
      const look = Math.min(LOOKS - 1, Math.floor((strength * 0.8 + 0.2 * hash01(x - began.x, y - began.y, 9)) * LOOKS));
      const [u0, u1] = [look, look + 1].map((i) => i / LOOKS);
      const [v0, v1] = [0, 1].map((i) => (TONES.indexOf(color) + i) / TONES.length);
      return [u0, v0, u1, v0, u1, v1, u0, v1];
    }));
    this.mesh = this.container.addChild(quadMesh(quads, 0xffffff, { texture: trailTexture(), uvs }));
  }

  /** The texture stays, for the next city. */
  destroy(): void {
    if (this.mesh) destroyQuadMesh(this.mesh);
    this.mesh = null;
  }
}

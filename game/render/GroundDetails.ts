/**
 * What grows on the ground: tufts of grass on slopes, and the flowers and tall grass of the meadows. It lies over the finished ground,
 * because it reaches from one tile into the next, and is gone where the map is small.
 */

import { Graphics, type Container } from 'pixi.js';
import { TileType } from '../core/Tile';
import { coreOf, turnOf, type CityView } from './cityView';
import { endlessHeights } from './terrain/tileCornerHeights';
import { tileToScreenWithHeight } from './IsoTransform';
import { clamp01 } from './life/quadWriter';
import { boundsKey, iterateVisibleTiles, type TileBounds } from './viewportCulling';
import { groundPaint } from './visuals/polygon/lightPicture';
import { heathPlants } from './heath';
import { hasHeath, heathAt, layMeadows, meadowPlants, type MeadowPlant } from './meadows';
import { isShore, type VertexHeight } from './visuals/polygon/shoreLine';
import { slopeTufts } from './visuals/polygon/slopeShade';
import { HEATH, MEADOW, TUFT } from './visuals/style/groundColors';

/** Tufts in rows on a small map look like contour lines. */
const TUFT_FADE = [0.6, 0.75] as const;
/** From afar the flowers are crumbs, and the light green under them says enough. */
const PLANT_FADE = [0.45, 0.6] as const;

/** With so much heath the flowers and the golden tufts of the meadows end. */
const FLOWERS_TO = 0.5;

/** From the back to the front: bare ground and what is low, the flowers over the grass, and their hearts over all petals. */
const COLORS = [
  HEATH.gravel, HEATH.cushionShade, HEATH.cushion, HEATH.heath, HEATH.heather, HEATH.stoneShade, HEATH.stone, HEATH.stalk, HEATH.tuft, HEATH.gentian,
  TUFT.color, MEADOW.tall, MEADOW.gold, ...MEADOW.flowers, MEADOW.heart, MEADOW.darkHeart,
];

/** So many tiles along a side are drawn together, and again only when something in them changes: all in view would take longer than a frame. */
const SQUARE = 8;

interface Patch { tufts: Graphics; plants: Graphics; /** When it was last looked at, and what was there. */ land: string; ground: string }

export class GroundDetails {
  /** By the first tile of each, those in view and those that were. */
  private readonly patches = new Map<string, Patch>();
  private last = '';
  private land = '';

  constructor(private readonly ground: Container) {}

  /** `revision` counts the changes of roads, structures and terrain. */
  render(world: CityView, revision: number, bounds: TileBounds, zoom: number, isDataView: boolean): void {
    const land = `${revision} ${world.getTerrainRevision()}`;
    if (land !== this.land) {
      this.land = land;
      layMeadows(world);
    }
    const [tuftAlpha, plantAlpha] = [TUFT_FADE, PLANT_FADE].map(([from, to]) => clamp01((zoom - from) / (to - from)));
    // Among the colours of a data view flowers would look like data.
    const alphas = { tufts: tuftAlpha, plants: isDataView ? 0 : plantAlpha };
    const now = [land, boundsKey(bounds), alphas.tufts, alphas.plants].join();
    if (now === this.last) return;
    this.last = now;

    const inView = new Set<Patch>();
    if (alphas.tufts + alphas.plants > 0) for (const { x, y } of iterateVisibleTiles(bounds)) {
      const [left, top] = [x - (x % SQUARE), y - (y % SQUARE)];
      const patch = this.patchAt(left, top);
      inView.add(patch);
      if (patch.land === land) continue;
      patch.land = land;
      this.update(patch, world, { minX: left, maxX: left + SQUARE, minY: top, maxY: top + SQUARE });
    }
    for (const patch of this.patches.values()) for (const layer of ['tufts', 'plants'] as const) {
      const gfx = patch[layer];
      gfx.alpha = alphas[layer];
      const shown = inView.has(patch) && alphas[layer] > 0;
      if (shown === (gfx.parent !== null)) continue;
      if (shown) this.ground.addChild(gfx);
      else this.ground.removeChild(gfx);
    }
  }

  private patchAt(left: number, top: number): Patch {
    const key = `${left},${top}`;
    let patch = this.patches.get(key);
    if (patch === undefined) {
      patch = { tufts: new Graphics(), plants: new Graphics(), land: '', ground: '' };
      for (const gfx of [patch.tufts, patch.plants]) {
        // Above every tile; nothing else that stands on the ground lies where they are.
        gfx.zIndex = Number.MAX_SAFE_INTEGER;
        // Pixi stops batching a context at 200 points.
        gfx.context.batchMode = 'batch';
      }
      this.patches.set(key, patch);
    }
    return patch;
  }

  private update(patch: Patch, world: CityView, tiles: TileBounds): void {
    const map = world.getMap();
    const turn = turnOf(world);
    const heightAt = endlessHeights(world.getTerrain());
    const open = [...iterateVisibleTiles(tiles)].filter(({ x, y }) => map.getTile(x, y)?.type === TileType.GRASS && world.getStructureMap().getStructureAt(x, y) === null);
    // A beach shows on tiles beside the corner that makes it, and heath one farther.
    const corners = [...iterateVisibleTiles({ minX: tiles.minX - 2, maxX: tiles.maxX + 3, minY: tiles.minY - 2, maxY: tiles.maxY + 3 })];
    const ground = [turn.direction, ...open.map(({ x, y }) => `${x},${y}`), ...corners.map(({ x, y }) => heightAt(x, y))].join(' ');
    if (ground === patch.ground) return;
    patch.ground = ground;

    const coreHeightAt = endlessHeights(coreOf(world).getTerrain());
    const [tufts, plants] = [new Map<number, number[][]>(), new Map<number, number[][]>()];
    for (const { x, y } of open) {
      const height: VertexHeight = (dx, dy) => heightAt(x + dx, y + dy);
      if (world.isWater(x, y) || isShore(height)) continue;
      const core = turn.coreTile({ x, y });
      const place = turn.place(core);
      /** Where at least `from` and at most `to` of the ground is heath. */
      const stand = (shapes: Map<number, number[][]>, { at: [coreU, coreV], color, shape, scale }: MeadowPlant, from = 0, to = 1) => {
        const point = turn.point({ x: core.x + coreU, y: core.y + coreV });
        const [u, v] = [point.x - x, point.y - y];
        const heath = heathAt(point.x, point.y);
        if (heath < from || heath > to) return;
        const foot = tileToScreenWithHeight(point, (height(0, 0) * (1 - u) + height(1, 0) * u) * (1 - v) + (height(0, 1) * (1 - u) + height(1, 1) * u) * v);
        const points = shape.flatMap(([dx, dy]) => [foot.x + dx * scale, foot.y + dy * scale]);
        const others = shapes.get(color);
        if (others) others.push(points);
        else shapes.set(color, [points]);
      };
      for (const at of slopeTufts(place.x, place.y, (dx, dy) => coreHeightAt(core.x + dx, core.y + dy))) stand(tufts, { at, ...TUFT, scale: 1 });
      for (const plant of meadowPlants(place.x, place.y)) stand(plants, plant, 0, FLOWERS_TO);
      if (hasHeath(height)) for (const plant of heathPlants(place)) stand(plants, plant, plant.from);
    }
    for (const [gfx, shapes] of [[patch.tufts, tufts], [patch.plants, plants]] as const) {
      gfx.clear();
      // One fill for all of a color: every fill keeps more than a kilobyte in memory.
      for (const color of COLORS) {
        const polygons = shapes.get(color);
        if (polygons === undefined) continue;
        for (const points of polygons) gfx.poly(points);
        gfx.fill(groundPaint(color));
      }
    }
  }

  destroy(): void {
    for (const { tufts, plants } of this.patches.values()) for (const gfx of [tufts, plants]) gfx.destroy();
  }
}

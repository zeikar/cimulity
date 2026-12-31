/**
 * The light that streets with power throw on the ground at night: one soft picture with a pixel for each tile, laid over the
 * land as one mesh below everything built. A district without power stays dark in it, also from far out, where single lamps
 * are too small to be drawn.
 */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import { roadHeight } from '../core/Terrain';
import { TileType } from '../core/Tile';
import { type CityView } from './cityView';
import { tileToScreenWithHeight } from './IsoTransform';
import { destroyQuadMesh } from './quadMesh';

/** As the light of a lamp: it covers less than it shines, so it brightens without a blend mode of its own. */
export const GLOW = { color: [178, 104, 34], cover: 0.18 } as const;
/** Of the ground of a lot: a tint multiplies, and the mesh adds. */
const YARD_BRIGHTNESS = 0.75;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** 0..1 for each tile of the turned map: streets that have power and something built beside them, blurred into their surroundings. Pure. */
export function streetLight(world: CityView): Float32Array {
  const map = world.getMap();
  const [w, h] = [map.getWidth(), map.getHeight()];
  const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
  const isBuilt = (x: number, y: number) => map.getBuildings().getBuildingAt(x, y) !== null || world.getStructureMap().getStructureAt(x, y) !== null;
  const lit = new Uint8Array((w + 2) * (h + 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (isRoad(x, y) && world.getPowerMap().isPowered(x, y) && SIDES.some(([dx, dy]) => isBuilt(x + dx, y + dy))) lit[(y + 1) * (w + 2) + x + 1] = 1;
  }
  const row = (i: number) => lit[i - 1] + 2 * lit[i] + lit[i + 1];
  return Float32Array.from({ length: w * h }, (_, i) => {
    const at = (Math.floor(i / w) + 1) * (w + 2) + (i % w) + 1;
    return (row(at - w - 2) + 2 * row(at) + row(at + w + 2)) / 16;
  });
}

/** A mesh over the land as it is now, with its size as uvs. Pure. */
export function landMesh(world: CityView, w: number, h: number) {
  const [map, terrain] = [world.getMap(), world.getTerrain()];
  const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
  /** By a bridge its height and not that of the water. Not the floors of lots, which would pull the light off the street beside them. */
  const heightAt = (x: number, y: number) => {
    const height = terrain.getVertexHeight(x, y);
    return isRoad(x, y) || isRoad(x - 1, y) || isRoad(x - 1, y - 1) || isRoad(x, y - 1) ? roadHeight(height) : height;
  };
  const positions = new Float32Array((w + 1) * (h + 1) * 2);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint32Array(w * h * 6);
  for (let y = 0, i = 0; y <= h; y++) for (let x = 0; x <= w; x++, i += 2) {
    const at = tileToScreenWithHeight({ x, y }, heightAt(x, y));
    positions.set([at.x, at.y], i);
    uvs.set([x / w, y / h], i);
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 6) {
    const a = y * (w + 1) + x;
    indices.set([a, a + 1, a + w + 2, a, a + w + 2, a + w + 1], i);
  }
  return { positions, uvs, indices };
}

export class StreetGlow {
  private mesh: Mesh<MeshGeometry> | null = null;
  private texture: Texture | null = null;
  private pixels = new Uint8Array(0);
  private drawnFor = '';
  /** By tile of the picture, and how strong all of it is. */
  private light: Float32Array = new Float32Array(0);
  private strength = 0;

  constructor(private readonly container: Container) {}

  /** `revision` of the city, and the `strength` of the light in 0..1. By day nothing is worked out. */
  render(world: CityView, revision: number, strength: number): void {
    this.strength = strength;
    if (this.mesh) this.mesh.alpha = strength;
    if (strength === 0) return;
    const [w, h] = [world.getMap().getWidth(), world.getMap().getHeight()];
    const drawnFor = `${revision} ${world.getTerrainRevision()}`;
    if (drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      // Not only when the terrain changes: a new bridge lies above its water.
      this.lay(world, w, h);
      this.light = streetLight(world);
      this.light.forEach((light, i) => {
        GLOW.color.forEach((c, k) => { this.pixels[i * 4 + k] = c * light; });
        this.pixels[i * 4 + 3] = 255 * GLOW.cover * light;
      });
      this.texture!.source.update();
    }
    this.mesh!.alpha = strength;
  }

  /** The tint of ground that is drawn above the mesh, `ground` being that of all other ground. */
  tintOf(ground: number, tile: number): number {
    const light = this.strength === 0 ? 0 : (this.light[tile] ?? 0) * this.strength;
    return GLOW.color.reduce((tint, add, i) => {
      const own = (ground >> (16 - 8 * i)) & 255;
      return tint * 256 + Math.min(255, Math.round(own * (1 - GLOW.cover * light) + (add * light) / YARD_BRIGHTNESS));
    }, 0);
  }

  /** The mesh over the land as it is now. */
  private lay(world: CityView, w: number, h: number): void {
    const { positions, uvs, indices } = landMesh(world, w, h);
    if (this.mesh === null) {
      this.pixels = new Uint8Array(w * h * 4);
      this.texture = new Texture({ source: new BufferImageSource({ resource: this.pixels, width: w, height: h, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }) });
      const geometry = new MeshGeometry({ positions, uvs, indices });
      geometry.batchMode = 'no-batch'; // As in quadMesh.
      this.mesh = this.container.addChild(new Mesh({ geometry, texture: this.texture }));
    } else {
      Object.assign(this.mesh.geometry, { positions, uvs, indices });
      // Seen from the next side, a map that is longer than it is wide changes places.
      this.texture!.source.resize(w, h);
    }
  }

  destroy(): void {
    if (this.mesh) destroyQuadMesh(this.mesh);
    this.texture?.destroy(true);
  }
}

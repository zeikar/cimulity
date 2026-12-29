/**
 * Draws the cut through the land along the two map edges that face the viewer.
 */

import { BufferImageSource, Texture, type Container, type Mesh } from 'pixi.js';
import { turnOf, type CityView } from './cityView';
import { screenToTileRaw } from './IsoTransform';
import { EDGE_LAYERS, edgeFaces, edgeQuads, type EdgeLayer } from './mapEdge';
import { destroyQuadMesh, quadMesh, type Quad } from './quadMesh';
import { lightBetween, times, type Daylight } from './visuals/style/daylight';
import { EARTH, EDGE_STONE, LEDGE, SAND_CUT, TURF, WATER_CUT } from './visuals/style/groundColors';
import { DEPTH_FILL, depthUv } from './waterDepth';

const COLORS: Record<EdgeLayer, { light: number; dark: number }> = {
  earth: EARTH, lower: EARTH.lower, lowest: EARTH.lowest, root: EARTH.root, stoneLine: EDGE_STONE.line, stone: EDGE_STONE.base, stoneLight: EDGE_STONE.glow,
  line: EARTH.line, rockLine: { light: LEDGE.line, dark: LEDGE.line }, rock: { light: LEDGE.sun, dark: LEDGE.shade }, soil: EARTH.soil, grass: TURF, sand: SAND_CUT, water: WATER_CUT,
};
/** The east side has the light, as slopes that fall to the east and the right walls of buildings do. Water comes last, and its light is one of its own. */
const PARTS = (['land', 'water'] as const).flatMap((ground) => ([['south', 'dark'], ['east', 'light']] as const).flatMap(([side, light]) =>
  EDGE_LAYERS.filter((layer) => (layer === 'water') === (ground === 'water')).map((layer) => ({ side, ground, layer, color: COLORS[layer][light] }))));

export class MapEdgeRenderer {
  /** One pixel for each of PARTS: so all of the land is one mesh, and a season paints pixels. */
  private readonly pixels = new Uint8Array(PARTS.length * 4).fill(255);
  private readonly paints = new Texture({
    source: new BufferImageSource({ resource: this.pixels, width: PARTS.length, height: 1, alphaMode: 'premultiplied-alpha', scaleMode: 'nearest', autoGarbageCollect: false }),
  });
  private meshes: Mesh[] = [];
  private water: Mesh | null = null;
  private lastRev = -1;
  /** The faces it shows, as text. */
  private drawnFor = '';
  /** The light on water and on rock, over that of the ground. */
  private waterLight = 0xffffff;
  private rockLight = 0xffffff;
  private colorOf = (color: number): number => color;

  constructor(private readonly container: Container) {
    this.paint();
  }

  /** Both edges at once: apart from the tiles, so that culling a tile cannot take away a face still in view. */
  render(city: CityView): void {
    const [terrain, rev] = [city.getTerrain(), city.getTerrainRevision()];
    if (rev === this.lastRev) return;
    this.lastRev = rev;
    const faces = edgeFaces(terrain);
    // Most of the land that changes is not at the edge, and to draw it takes most of a frame.
    const drawnFor = JSON.stringify(faces);
    if (drawnFor === this.drawnFor) return;
    this.drawnFor = drawnFor;
    this.clear();
    const { began } = turnOf(city);
    // Along the south edge and up the east one, of which new land has left one or both where they were.
    const start = Math.min(terrain.getWidth(), terrain.getHeight());
    const sides = edgeQuads(faces, began.x + terrain.getHeight() - began.y - start);
    const [land, water] = (['land', 'water'] as const).map((ground) => {
      const parts = PARTS.map(({ side, layer, ground: of }, i) => ({ quads: of === ground ? sides[side][layer] : [], u: (i + 0.5) / PARTS.length }));
      const quads = parts.flatMap((part) => part.quads);
      const uvs = new Float32Array(quads.length * 8).fill(0.5);
      let at = 0;
      for (const part of parts) for (const end = at + part.quads.length * 8; at < end; at += 2) uvs[at] = part.u;
      return quadMesh(quads, 0xffffff, { texture: this.paints, uvs });
    });
    // Over the water of each side: as deep as the water above it.
    const depths = (['south', 'east'] as const).map((side) => {
      const wet: Quad[] = sides[side].water;
      const uvs = new Float32Array(wet.flatMap(([a, b]) => {
        const [from, to] = [a, b].map(({ x, y }) => depthUv(screenToTileRaw(x, y)));
        return [...from, ...to, ...to, ...from];
      }));
      return quadMesh(wet, side === 'east' ? 0xffffff : lightBetween(WATER_CUT.light, WATER_CUT.dark), { texture: DEPTH_FILL.texture, uvs });
    });
    this.water = water;
    this.water.tint = this.waterLight;
    this.meshes = [land, water, ...depths];
    this.container.addChild(...this.meshes);
  }

  showLight({ water, rock }: Pick<Daylight, 'water' | 'rock'>): void {
    this.waterLight = water;
    if (this.water) this.water.tint = water;
    if (rock === this.rockLight) return;
    this.rockLight = rock;
    this.paint();
  }

  /** What hangs over the edge is grass or snow. */
  showSeason(colorOf: (color: number) => number): void {
    this.colorOf = colorOf;
    this.paint();
  }

  private paint(): void {
    PARTS.forEach(({ layer, color }, i) => {
      const now = times(this.colorOf(color), layer === 'rock' || layer === 'rockLine' ? this.rockLight : 0xffffff);
      this.pixels.set([now >> 16, (now >> 8) & 255, now & 255], i * 4);
    });
    this.paints.source.update();
  }

  private clear(): void {
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
    this.water = null;
  }

  destroy(): void {
    this.clear();
    this.paints.destroy(true);
  }
}

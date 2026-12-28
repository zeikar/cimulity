/**
 * Draws the cut through the land along the two map edges that face the viewer.
 */

import type { Container, Mesh } from 'pixi.js';
import type { TerrainView } from './cityView';
import { screenToTileRaw } from './IsoTransform';
import { edgeFaces, type EdgeFace } from './mapEdge';
import { destroyQuadMesh, quadMesh } from './quadMesh';
import { lightBetween, times } from './visuals/style/daylight';
import { EARTH, TURF, WATER_CUT } from './visuals/style/groundColors';
import { DEPTH_FILL, depthUv } from './waterDepth';

/** World px from the upper edge of the cut down to where the roots and dark soil end. */
const TURF_DEPTH = 4;
/** From the lower edge of the cut up to where each of the two deeper layers begins, so that these run straight, as it does. */
const [LOWER, LOWEST] = [22, 9];

type Points = EdgeFace['points'];
const whole = (points: Points): Points => points;
const upTo = (depth: number) => ([a, b]: Points): Points => [a, b, { x: b.x, y: b.y + depth }, { x: a.x, y: a.y + depth }];
const above = (height: number) => ([, , c, d]: Points): Points => [{ x: d.x, y: d.y - height }, { x: c.x, y: c.y - height }, c, d];

/** Water after the earth it covers. The east side has the light, as slopes that fall to the east and the right walls of buildings do. */
const LAYERS = ([['south', 'dark'], ['east', 'light']] as const).flatMap(([side, light]) => ([
  { side, ground: 'earth', color: EARTH[light], part: whole },
  { side, ground: 'earth', color: EARTH.lower[light], part: above(LOWER) },
  { side, ground: 'earth', color: EARTH.lowest[light], part: above(LOWEST) },
  { side, ground: 'earth', color: TURF[light], part: upTo(TURF_DEPTH) },
  { side, ground: 'water', color: WATER_CUT[light], part: whole },
] as const));

export class MapEdgeRenderer {
  private meshes: Mesh[] = [];
  /** Over the water of each side: as deep as the water above it. */
  private depths: Mesh[] = [];
  private lastRev = -1;
  /** The light on water, over that of the ground. */
  private water = 0xffffff;
  private colorOf = (color: number): number => color;

  constructor(private readonly container: Container) {}

  /** Both edges at once: apart from the tiles, so that culling a tile cannot take away a face still in view. */
  render(terrain: TerrainView, rev: number): void {
    if (rev === this.lastRev) return;
    this.lastRev = rev;
    this.destroy();
    const faces = edgeFaces(terrain);
    this.meshes = LAYERS.map(({ side, ground, color, part }) =>
      quadMesh(faces.filter((face) => face.side === side && face.ground === ground).map((face) => part(face.points)), color));
    this.depths = (['south', 'east'] as const).map((side) => {
      const wet = faces.filter((face) => face.side === side && face.ground === 'water').map(({ points }) => points);
      const uvs = new Float32Array(wet.flatMap(([a, b]) => {
        const [from, to] = [a, b].map(({ x, y }) => depthUv(screenToTileRaw(x, y)));
        return [...from, ...to, ...to, ...from];
      }));
      return quadMesh(wet, side === 'east' ? 0xffffff : lightBetween(WATER_CUT.light, WATER_CUT.dark), { texture: DEPTH_FILL.texture, uvs });
    });
    this.container.addChild(...this.meshes, ...this.depths);
    this.showWaterLight(this.water);
    this.showSeason(this.colorOf);
  }

  showWaterLight(light: number): void {
    this.water = light;
    this.meshes.forEach((mesh, i) => { if (LAYERS[i].ground === 'water') mesh.tint = times(LAYERS[i].color, light); });
  }

  /** The uppermost strip is grass or snow. */
  showSeason(colorOf: (color: number) => number): void {
    this.colorOf = colorOf;
    this.meshes.forEach((mesh, i) => { if (LAYERS[i].ground === 'earth') mesh.tint = colorOf(LAYERS[i].color); });
  }

  destroy(): void {
    [...this.meshes, ...this.depths].forEach(destroyQuadMesh);
    this.meshes = [];
    this.depths = [];
  }
}

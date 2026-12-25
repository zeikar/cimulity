/**
 * Draws the cut through the land along the two map edges that face the viewer.
 */

import type { Container, Mesh } from 'pixi.js';
import type { TerrainView } from './cityView';
import { edgeFaces, type EdgeFace } from './mapEdge';
import { destroyQuadMesh, quadMesh } from './quadMesh';
import { times } from './visuals/style/daylight';
import { EARTH, TURF, WATER_CUT } from './visuals/style/groundColors';

/** World px from the upper edge of the cut down to where the roots and dark soil end. */
const TURF_DEPTH = 4;
/** From the lower edge of the cut up to where each of the two deeper layers begins, so that these run straight, as it does. */
const [LOWER, LOWEST] = [22, 9];

type Points = EdgeFace['points'];
const whole = (points: Points): Points => points;
const upTo = (depth: number) => ([a, b]: Points): Points => [a, b, { x: b.x, y: b.y + depth }, { x: a.x, y: a.y + depth }];
const above = (height: number) => ([, , c, d]: Points): Points => [{ x: d.x, y: d.y - height }, { x: c.x, y: c.y - height }, c, d];

/** Water after the earth it covers. The south side has the light, as slopes that fall to the south do. */
const LAYERS = ([['south', 'light'], ['east', 'dark']] as const).flatMap(([side, light]) => ([
  { side, ground: 'earth', color: EARTH[light], part: whole },
  { side, ground: 'earth', color: EARTH.lower[light], part: above(LOWER) },
  { side, ground: 'earth', color: EARTH.lowest[light], part: above(LOWEST) },
  { side, ground: 'earth', color: TURF[light], part: upTo(TURF_DEPTH) },
  { side, ground: 'water', color: WATER_CUT[light], part: whole },
] as const));

export class MapEdgeRenderer {
  private meshes: Mesh[] = [];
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
    this.container.addChild(...this.meshes);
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
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
  }
}

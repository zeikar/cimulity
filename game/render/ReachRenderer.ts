/**
 * What the building in hand, or the one whose info is open, reaches: a tint on the ground with a line
 * round it, and the buildings that gain in a paler one, with a line round each (ReachRims). On the
 * ground alone it would not show in a dense city, and over the buildings it would look like fog.
 */

import { Graphics, type Container, type Mesh } from 'pixi.js';
import type { Reach } from '../core/reach';
import type { BuildingView, TerrainView } from './cityView';
import type { TileCoord } from '../types/coordinates';
import { outlineLoops } from './areaOutline';
import type { Drawn } from './BuildingOutline';
import type { DataView } from './dataView';
import { projectTileCornerScreen } from './IsoTransform';
import { ReachRims } from './ReachRims';
import { destroyQuadMesh, quadMesh, type Quad } from './quadMesh';
import { tileCornerHeights } from './terrain/tileCornerHeights';
import type { Turn } from './turn';

/** Near those of shops and industry in Land value; the red of a refused preview is taken. */
const COLORS = { good: 0x5cb8ff, harm: 0x9a70ff } as const;
/** Of the buildings. The tint is pale, so that each still shows what it is; the line tells it from the light blue glass of offices. */
const BUILDINGS = { good: { tint: 0xa9cbff, rim: 0x1f6fd0 }, harm: { tint: 0xc9b4ff, rim: 0x5f35c4 } } as const;
const GAINS_ALPHA = 0.55;
const SHARED_ALPHA = 0.28;
const EDGE = { color: 0x24323a, width: 4, alpha: 0.5 } as const;
const LINE_WIDTH = 2;

export class ReachRenderer {
  private reach: Reach | null = null;
  /** What `reach`, the terrain and the zoom were when it was drawn. */
  private drawn: readonly unknown[] = [];
  private meshes: Mesh[] = [];
  private readonly line = new Graphics();

  private readonly rims: ReachRims;

  /** `above` lies over the buildings, `container` below them. */
  constructor(private readonly container: Container, buildingContainer: Container, private readonly above: Container) {
    this.rims = new ReachRims(buildingContainer);
  }

  setReach(reach: Reach | null): void {
    this.reach = reach;
  }

  /** The tint of each building, for TileRenderer. */
  tints(): ((building: BuildingView) => number | null) | null {
    if (this.reach === null) return null;
    const { harms, buildings } = this.reach;
    return ({ id }) => (buildings.has(id) ? BUILDINGS[harms ? 'harm' : 'good'].tint : null);
  }

  /** The lines round the buildings. Call it in every frame, after the buildings; `hidden` while a data view has their colours. */
  renderRims(drawn: (id: number) => Drawn | null, lineScale: number, hidden: boolean): void {
    if (this.reach === null || hidden) this.rims.clear();
    else this.rims.render(this.reach.buildings, BUILDINGS[this.reach.harms ? 'harm' : 'good'].rim, drawn, lineScale);
  }

  /**
   * `lineScale` widens the line on a map zoomed out. The reach is in tiles of core. A tint would change the colours of a data
   * view, so there nothing shows but in Traffic a line round the land where a station would be the first to halve it. It lies
   * over the buildings: they are low there, and behind them it would be in pieces. So do the lines of `around` and `harmed`, which have no
   * tint to hold their pieces together. With `around` the line runs round that land alone, and `gains` is tinted below the buildings. In the view of the
   * subway only this line shows, in white: workplaces are as blue there as it is elsewhere.
   */
  render(terrain: TerrainView, rev: number, lineScale: number, turn: Turn, view: DataView): void {
    const { reach } = this;
    const now = [reach, rev, lineScale, view];
    if (now.every((value, i) => value === this.drawn[i])) return;
    this.drawn = now;
    this.meshes.forEach(destroyQuadMesh);
    this.meshes = [];
    this.line.clear();
    if (reach === null || (view !== 'none' && view !== 'traffic' && view !== 'subway')) return;

    const color = reach.harms ? COLORS.harm : COLORS.good;
    const corners = (tile: TileCoord): Quad => {
      const { topH, rightH, bottomH, leftH } = tileCornerHeights(terrain, tile.x, tile.y);
      return [
        projectTileCornerScreen(tile, 'top', topH),
        projectTileCornerScreen(tile, 'right', rightH),
        projectTileCornerScreen(tile, 'bottom', bottomH),
        projectTileCornerScreen(tile, 'left', leftH),
      ];
    };
    const isTraffic = view === 'traffic';
    const [gains, shared, around, harmed] = (isTraffic ? [reach.fresh ?? [], [], [], []] : view === 'subway' ? [[], [], reach.around ?? [], []] : [reach.gains, reach.shared, reach.around ?? [], reach.harmed ?? []]).map((tiles) => tiles.map((tile) => turn.tile(tile)));
    for (const [tiles, alpha] of [[gains, GAINS_ALPHA], [shared, SHARED_ALPHA]] as const) {
      if (isTraffic || tiles.length === 0) continue;
      const mesh = quadMesh(tiles.map(corners), color);
      mesh.alpha = alpha;
      this.meshes.push(mesh);
    }
    // Each has its own line: the land that is harmed can lie in the middle of the land that gains.
    for (const [tiles, lineColor] of [[around.length > 0 ? around : [...gains, ...shared], view === 'subway' ? 0xffffff : color], [harmed, COLORS.harm]] as const) {
      const loops = outlineLoops(tiles).map((loop) => loop.map(({ tile, corner }) => corners(tile)[corner]));
      for (const style of [EDGE, { color: lineColor, width: LINE_WIDTH, alpha: 1 }]) {
        for (const loop of loops) this.line.poly(loop).stroke({ ...style, width: style.width * lineScale });
      }
    }
    // Beside `harmed` a tint would say good and bad of the same ground.
    if (harmed.length === 0 && this.meshes.length > 0) this.container.addChild(...this.meshes);
    if (isTraffic || around.length + harmed.length > 0) this.above.addChildAt(this.line, 0);
    else this.container.addChild(this.line);
  }

  destroy(): void {
    this.meshes.forEach(destroyQuadMesh);
    this.line.destroy();
    this.rims.clear();
  }
}

/**
 * Draws what stands on the long bridges, see bridgeGeometry.ts: for every tile of one a drawing behind the traffic and one
 * before it. The deck is part of the ground (DiamondTileVisual).
 */

import { Graphics, type Container } from 'pixi.js';
import type { BridgeSpan } from '../core/bridgeSpans';
import type { TileCoord } from '../types/coordinates';
import { bridgePieces } from './bridgeGeometry';
import type { DepthOrder } from './depthOrder';
import type { Turn } from './turn';
import { paintFaces } from './visuals/polygon/paintKit';

/** From the place of the cars of a layer: behind the lamps on the far pavement. */
const BACK = -0.35;
/** From the place of the tile: before the lamps on the near pavement. */
const FRONT = 0.3;

export class BridgeRenderer {
  private drawn: { tile: TileCoord; back: Graphics; front: Graphics }[] = [];
  private depthRevision = -1;
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container) {}

  /** Call it once the draw order of the frame is known. `viewing`: a data view is on, and its colours on the road must stay readable. */
  render(spans: readonly BridgeSpan[], turn: Turn, depth: DepthOrder, viewing: boolean): void {
    const key = viewing ? '' : `${turn.direction}:${spans.map(({ kind, from, to }) => [kind, from.x, from.y, to.x, to.y].join()).join(';')}`;
    if (key === this.key && depth.revision === this.depthRevision) return;
    this.depthRevision = depth.revision;
    if (key !== this.key) {
      this.clear();
      this.key = key;
      if (!viewing) {
        this.drawn = spans.flatMap((span) => bridgePieces(span, turn)).map(({ tile, back, front }) => {
          const [behind, before] = [back, front].map((shapes) => this.buildingContainer.addChild(new Graphics(paintFaces({ shapes }))));
          return { tile, back: behind, front: before };
        });
      }
    }
    for (const { tile: { x, y }, back, front } of this.drawn) {
      back.zIndex = depth.roadZIndex(depth.layerAt(x, y)) + BACK;
      front.zIndex = depth.zIndexAt(x, y) + FRONT;
    }
  }

  private clear(): void {
    for (const { back, front } of this.drawn) for (const graphics of [back, front]) graphics.destroy({ context: true });
    this.drawn = [];
  }

  destroy(): void {
    this.clear();
    // buildingContainer is owned by PixiApp.
  }
}

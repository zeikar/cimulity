/**
 * Draws the bus stops, or the entrances of the subway: per road layer (see depthOrder.ts) one drawing of all that stands on the far pavements, behind the traffic,
 * per stop one of what stands on the near pavement, before it, and one of all shadows on the ground.
 *
 * The draw order changes with every tick that changes a tile, mostly without any effect here, so it is compared first.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import { TileType } from '../core/Tile';
import type { TileCoord } from '../types/coordinates';
import { silhouetteOf, type DrawnDeck, type PickTarget } from './buildingPick';
import type { busStopShapes } from './busStopShapes';
import { coreOf, surfaceOf, turnOf, type CityView } from './cityView';
import type { DepthOrder } from './depthOrder';
import { groundLift } from './life/carTraffic';
import { roadAutoTile } from './roadAutoTile';
import type { Shape } from './visuals/polygon/buildingKit';
import { SHADOW_Z, greyContext, paintFaces } from './visuals/polygon/paintKit';
import { SHADOW_ALPHA, SHADOW_COLOR } from './visuals/style/tone';

/** From the place of the cars of a layer, and from the place of the tile: where the lamps on the two pavements are. */
const BEHIND_TRAFFIC = -0.3;
const BEFORE_TRAFFIC = 0.05;

export class StopRenderer {
  private drawn: Graphics[] = [];
  private picks: (DrawnDeck & { body: Graphics })[] = [];
  private depthRevision = -1;
  private stopRevision = -1;
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container, private readonly layer: 'getBusStops' | 'getEntrances', private readonly shapesOf: typeof busStopShapes) {}

  /** What is drawn now, for picking: a far one covers the land behind its road. */
  *pickTargets(world: CityView): Generator<PickTarget> {
    // One bulldozed since the last frame is still drawn, but gone.
    for (const { silhouette, tile, body } of this.picks) if (world[this.layer]().has(tile.x, tile.y)) yield { silhouette, at: body.position, z: body.zIndex, tile };
  }

  /** Those that are still drawn although they are gone: until the next frame, what an action just took. */
  goneStops(world: CityView): DrawnDeck[] {
    return this.picks.filter(({ tile }) => !world[this.layer]().has(tile.x, tile.y));
  }

  /** Call it once the draw order of the frame is known. `viewing`: a data view is on. */
  render(world: CityView, depth: DepthOrder, viewing: boolean): void {
    const core = coreOf(world);
    const stops = core[this.layer]();
    const view = viewing ? 'grey' : 'none';
    if (depth.revision === this.depthRevision && stops.revision === this.stopRevision && this.key.startsWith(view)) return;
    this.depthRevision = depth.revision;
    this.stopRevision = stops.revision;

    const turn = turnOf(world);
    const isRoad = (x: number, y: number) => world.getMap().getTile(x, y)?.type === TileType.ROAD;
    // From the back of the map to the front, because those of a layer share a drawing.
    const places = stops.cells().map((cell) => turn.tile({ x: cell % stops.width, y: Math.floor(cell / stops.width) }))
      .sort((a, b) => a.x + a.y - b.x - b.y)
      .map((tile) => ({
        tile, layer: depth.layerAt(tile.x, tile.y), z: depth.zIndexAt(tile.x, tile.y),
        road: roadAutoTile((dx, dy) => isRoad(tile.x + dx, tile.y + dy)), hasPower: world.getPowerMap().isPowered(tile.x, tile.y),
      }));
    const key = view + JSON.stringify([world.getTerrainRevision(), places]);
    if (key === this.key) return;
    this.clear();
    this.key = key;

    const surface = surfaceOf(world);
    const pieces = places.map(({ tile, layer, z, road, hasPower }) => ({
      tile, layer, z, ...this.shapesOf(road, tile, ({ x, y }) => groundLift(surface, { x: tile.x + x, y: tile.y + y }), hasPower),
    }));
    for (const layer of new Set(places.map((place) => place.layer))) {
      const inLayer = pieces.filter((piece) => piece.layer === layer && piece.far.length > 0);
      const body = this.mount(inLayer.flatMap(({ far }) => far), depth.roadZIndex(layer) + BEHIND_TRAFFIC, viewing);
      for (const { far, tile } of inLayer) this.keep(far, tile, body);
    }
    for (const { near, tile, z } of pieces) {
      if (near.length > 0) this.keep(near, tile, this.mount(near, z + BEFORE_TRAFFIC, viewing));
    }
    // It would darken the colours of a data view.
    if (viewing || pieces.length === 0) return;
    const shadow = new GraphicsContext();
    shadow.batchMode = 'batch';
    for (const points of pieces.flatMap((piece) => piece.shadow)) shadow.poly(points.flatMap(({ x, y }) => [x, y]));
    this.add(shadow.fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA }), SHADOW_Z);
  }

  /** The first shape is what stands on the ground: a slab, or the pole of a sign. */
  private keep(shapes: Shape[], tile: TileCoord, body: Graphics): void {
    this.picks.push({ silhouette: silhouetteOf(shapes), line: shapes[0].points.slice(0, 2), tile, body });
  }

  private mount(shapes: Shape[], zIndex: number, viewing: boolean): Graphics {
    const faces = paintFaces({ shapes });
    if (!viewing) return this.add(faces, zIndex);
    const grey = greyContext(faces);
    faces.destroy();
    return this.add(grey, zIndex);
  }

  private add(context: GraphicsContext, zIndex: number): Graphics {
    const graphics = new Graphics(context);
    graphics.zIndex = zIndex;
    this.buildingContainer.addChild(graphics);
    this.drawn.push(graphics);
    return graphics;
  }

  private clear(): void {
    for (const graphics of this.drawn) graphics.destroy({ context: true });
    this.drawn = [];
    this.picks = [];
  }

  destroy(): void {
    this.clear();
    // buildingContainer is owned by PixiApp.
  }
}

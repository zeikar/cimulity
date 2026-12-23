/**
 * Draws what moves in the city, among the buildings.
 *
 * Changing the draw order, or adding and removing objects, makes Pixi collect the whole stage again, about 10 ms in a big
 * city. So a car or a puff is not an object: one mesh per road layer (see depthOrder.ts) holds all cars on it and the smoke
 * of the layer behind it, and only its points change from frame to frame.
 */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import { ELEVATION_HEIGHT, type Terrain } from '../../core/Terrain';
import type { World } from '../../core/World';
import { TileType } from '../../core/Tile';
import type { DepthOrder } from '../depthOrder';
import { iterateVisibleTiles, type TileBounds, type VisibleTileBounds } from '../viewportCulling';
import { AXLE_DISTANCE, CarTraffic, carOpacity, streetsOf, type Car, type Streets, type View } from './carTraffic';
import { CAR_COLORS, CAR_SWATCHES, drawCar } from './carShape';
import { SMOKE_SWATCHES, drawPuffs, puffsAbove, smokingChimneys, type SmokingChimney } from './chimneySmoke';
import { QuadWriter, clamp01, colorPicture } from './quadWriter';

const SWATCHES = [...CAR_SWATCHES, ...SMOKE_SWATCHES];

/** Pace by game speed. A fast game moves a little faster on the map, too: at three times the speed it would be frantic. */
const PACE = [0, 1, 1.3, 1.6];

/** Cars and smoke are gone below the first zoom and fully there from the second. */
const FADE_ZOOM = [0.42, 0.5] as const;

class SwatchMesh {
  readonly writer = new QuadWriter(SWATCHES);
  readonly mesh: Mesh;
  private readonly geometry: MeshGeometry;

  constructor(texture: Texture) {
    const { positions, uvs } = this.writer;
    this.geometry = new MeshGeometry({ positions, uvs, indices: this.indices() });
    // A batched one would share a buffer with the buildings, and every step would send all of them to the card again.
    this.geometry.batchMode = 'no-batch';
    this.mesh = new Mesh({ geometry: this.geometry, texture });
  }

  private indices(): Uint32Array {
    const quads = this.writer.positions.length / 8;
    return Uint32Array.from({ length: quads * 6 }, (_, i) => Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
  }

  /** Show the quads written since `begin`. */
  upload(): void {
    this.writer.end();
    const { positions, uvs } = this.writer;
    if (positions !== this.geometry.positions) this.geometry.indices = this.indices();
    this.geometry.positions = positions;
    this.geometry.uvs = uvs;
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}

/** In front of its whole block, behind the buildings across the next road. */
const smokeLayer = ({ tile }: SmokingChimney, depth: DepthOrder): number => depth.layerAt(tile.x, tile.y) + 1;

/** Height of the ground at a point of the map, in px. */
function groundLift(terrain: Terrain, x: number, y: number): number {
  const [tx, ty] = [Math.floor(x), Math.floor(y)];
  const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(tx, ty);
  const [u, v] = [x - tx, y - ty];
  return ELEVATION_HEIGHT * ((topH * (1 - u) + rightH * u) * (1 - v) + (leftH * (1 - u) + bottomH * u) * v);
}

export class LifeRenderer {
  private readonly traffic = new CarTraffic();
  private readonly layers = new Map<number, SwatchMesh>();
  private readonly texture: Texture;
  private lastBounds = '';
  /** Seconds the smoke has moved. */
  private clock = 0;

  constructor(private readonly buildingContainer: Container) {
    const { pixels, width, height } = colorPicture(SWATCHES);
    this.texture = new Texture({
      source: new BufferImageSource({ resource: pixels, width, height, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }),
    });
  }

  /** `seconds` since the last frame, and the `speed` of the game: 0 while it is paused. */
  render(world: World, depth: DepthOrder, bounds: VisibleTileBounds, view: View, seconds: number, speed: number): void {
    const opacity = clamp01((view.zoom - FADE_ZOOM[0]) / (FADE_ZOOM[1] - FADE_ZOOM[0]));
    if (opacity === 0) {
      this.hide();
      return;
    }
    const streets = streetsOf(world);
    const moved = seconds * PACE[speed];
    this.clock += moved;
    this.traffic.step(moved, streets, view);
    const chimneys = smokingChimneys(world, view);
    this.prepareLayers(world, depth, bounds.terrain, chimneys);

    for (const { writer } of this.layers.values()) writer.begin();
    // Cars on one road can hide each other.
    const middle = ({ front, rear }: Car) => front.x + front.y + rear.x + rear.y;
    for (const car of [...this.traffic.cars].sort((a, b) => middle(a) - middle(b))) {
      this.draw(car, streets, world.getTerrain(), depth, opacity);
    }
    for (const chimney of chimneys) {
      const { writer } = this.layer(smokeLayer(chimney, depth), depth);
      drawPuffs(writer, puffsAbove(chimney, this.clock), opacity);
    }
    for (const layer of this.layers.values()) layer.upload();
  }

  private draw(car: Car, streets: Streets, terrain: Terrain, depth: DepthOrder, opacity: number): void {
    const { front, rear } = car;
    const dir = { x: (front.x - rear.x) / AXLE_DISTANCE, y: (front.y - rear.y) / AXLE_DISTANCE };
    const [frontLift, rearLift] = [front, rear].map(({ x, y }) => groundLift(terrain, x, y));
    const { topH, rightH, leftH } = terrain.getTileCornerHeights(car.x, car.y);
    const pose = {
      x: (front.x + rear.x) / 2,
      y: (front.y + rear.y) / 2,
      dir,
      lift: (frontLift + rearLift) / 2,
      pitch: (frontLift - rearLift) / AXLE_DISTANCE,
      roll: ELEVATION_HEIGHT * ((leftH - topH) * dir.x - (rightH - topH) * dir.y),
    };
    // Between two tiles it counts to the one behind, or its tail would show in front of a building there.
    const [rearX, rearY] = [Math.floor(rear.x), Math.floor(rear.y)];
    const layer = depth.layerAt(car.x, car.y);
    const behind = streets.isRoad(rearX, rearY) ? Math.min(layer, depth.layerAt(rearX, rearY)) : layer;
    drawCar(this.layer(behind, depth).writer, car.kind, CAR_COLORS[car.color], pose, opacity * carOpacity(car));
  }

  private layer(index: number, depth: DepthOrder): SwatchMesh {
    let layer = this.layers.get(index);
    if (layer === undefined) {
      layer = new SwatchMesh(this.texture);
      layer.mesh.zIndex = depth.roadZIndex(index);
      this.buildingContainer.addChild(layer.mesh);
      this.layers.set(index, layer);
    }
    return layer;
  }

  /** Have the layers of all roads in view ready when the view moves by a tile, because then the stage changes anyway. */
  private prepareLayers(world: World, depth: DepthOrder, bounds: TileBounds, chimneys: SmokingChimney[]): void {
    const key = `${bounds.minX},${bounds.maxX},${bounds.minY},${bounds.maxY}`;
    if (key === this.lastBounds) return;
    this.lastBounds = key;
    const used = new Set(chimneys.map((chimney) => smokeLayer(chimney, depth)));
    for (const { x, y } of iterateVisibleTiles(bounds)) {
      if (world.getMap().getTile(x, y)?.type === TileType.ROAD) used.add(depth.layerAt(x, y));
    }
    for (const index of used) this.layer(index, depth);
    for (const [index, layer] of this.layers) {
      if (used.has(index)) continue;
      layer.destroy();
      this.layers.delete(index);
    }
  }

  /** Nothing moves and nothing is drawn until the next `render`. */
  hide(): void {
    if (this.layers.size === 0) return;
    this.traffic.clear();
    for (const layer of this.layers.values()) layer.destroy();
    this.layers.clear();
    this.lastBounds = '';
  }

  destroy(): void {
    this.hide();
    this.texture.destroy(true);
  }
}

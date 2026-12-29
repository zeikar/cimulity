/**
 * The four sides from which the city can be seen, and the way between the tiles of core and the tiles of the picture. Pure.
 *
 * In the picture x always leads to the lower right and y to the lower left, so nothing that draws knows of a turn.
 */

import type { Rect } from '../core/buildingFootprint';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { screenToTileRaw, tileToScreen } from './IsoTransform';

/** Quarter turns clockwise on the screen since the city was opened. */
export type Direction = 0 | 1 | 2 | 3;

export const addTurns = (direction: Direction, quarters: number): Direction => (((direction + quarters) % 4) + 4) % 4 as Direction;

/** A quarter turn takes (x, y) to (-y, x); what is added to it brings the map back to where its tiles count from 0. */
export class Turn {
  /** Size of the map in the picture. */
  readonly width: number;
  readonly height: number;
  private readonly cos: number;
  private readonly sin: number;
  /** What is added to a point, and to the first corner of a tile; `core`: on the way back. */
  private readonly pointAt: ScreenCoord;
  private readonly tileAt: TileCoord;
  private readonly corePointAt: ScreenCoord;
  private readonly coreTileAt: TileCoord;
  /**
   * The first tile in the picture of the map that the city began on: what is chosen by tiles of the picture, as the grass is, counts
   * from here. New land opens on one side only, so the first map was a square as long as the shorter side is now.
   */
  readonly began: TileCoord;

  /** `origin`: that of the World. */
  constructor(readonly direction: Direction, coreWidth: number, coreHeight: number, private readonly origin: Readonly<TileCoord> = { x: 0, y: 0 }) {
    const cos = (this.cos = [1, 0, -1, 0][direction]);
    const sin = (this.sin = [0, 1, 0, -1][direction]);
    this.width = sin === 0 ? coreWidth : coreHeight;
    this.height = sin === 0 ? coreHeight : coreWidth;
    const back = ({ x, y }: ScreenCoord) => ({ x: 0 - cos * x - sin * y, y: sin * x - cos * y + 0 });
    this.pointAt = { x: [0, coreHeight, coreWidth, 0][direction], y: [0, 0, coreHeight, coreWidth][direction] };
    this.corePointAt = back(this.pointAt);
    // The corner of a turned tile that comes first is another one.
    this.tileAt = { x: this.pointAt.x + (cos - sin - 1) / 2, y: this.pointAt.y + (sin + cos - 1) / 2 };
    this.coreTileAt = back(this.tileAt);
    const side = Math.min(coreWidth, coreHeight);
    const [from, to] = [this.point(origin), this.point({ x: origin.x + side, y: origin.y + side })];
    this.began = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y) };
  }

  /** Whatever is chosen by the place of a tile or point of core takes these numbers, which new land does not change. They can be negative. */
  place({ x, y }: ScreenCoord): ScreenCoord {
    return { x: x - this.origin.x, y: y - this.origin.y };
  }

  /** The tile of the picture that shows a tile of core. */
  tile({ x, y }: TileCoord): TileCoord {
    return { x: this.cos * x - this.sin * y + this.tileAt.x, y: this.sin * x + this.cos * y + this.tileAt.y };
  }

  /** The tile of core that a tile of the picture shows. */
  coreTile({ x, y }: TileCoord): TileCoord {
    return { x: this.coreX(x, y), y: this.coreY(x, y) };
  }

  /** The two halves of `coreTile`, for what is asked thousands of times in a frame. */
  coreX(x: number, y: number): number {
    return this.cos * x + this.sin * y + this.coreTileAt.x;
  }

  coreY(x: number, y: number): number {
    return this.cos * y - this.sin * x + this.coreTileAt.y;
  }

  /** Any point of the map, in tiles: a vertex, an axle of a car, the middle of the window. */
  point({ x, y }: ScreenCoord): ScreenCoord {
    return { x: this.cos * x - this.sin * y + this.pointAt.x, y: this.sin * x + this.cos * y + this.pointAt.y };
  }

  corePoint({ x, y }: ScreenCoord): ScreenCoord {
    return { x: this.cos * x + this.sin * y + this.corePointAt.x, y: this.cos * y - this.sin * x + this.corePointAt.y };
  }

  /** A way, not a place: which way a track runs. */
  way({ x, y }: ScreenCoord): ScreenCoord {
    return { x: this.cos * x - this.sin * y + 0, y: this.sin * x + this.cos * y + 0 };
  }

  /** A short way on flat ground, in px: a tree keeps its place beside the road. */
  offset(px: ScreenCoord): ScreenCoord {
    return this.direction === 0 ? px : tileToScreen(this.way(screenToTileRaw(px.x, px.y)));
  }

  rect({ x, y, w, h }: Rect): Rect {
    return spanned(this.tile({ x, y }), this.tile({ x: x + w - 1, y: y + h - 1 }));
  }

  coreRect({ x, y, w, h }: Rect): Rect {
    return spanned(this.coreTile({ x, y }), this.coreTile({ x: x + w - 1, y: y + h - 1 }));
  }
}

function spanned(a: TileCoord, b: TileCoord): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 };
}

/** The side a city opens on, for whoever is given no other. The size of the map does not matter to it. */
export const NOT_TURNED = new Turn(0, 0, 0);

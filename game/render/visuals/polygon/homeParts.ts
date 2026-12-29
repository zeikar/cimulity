/** Parts that all houses share: doors where the hedge along the street is open, with slabs before them, and rows of windows. Pure. */

import { both, wallPx, type Axis, type BuildingKit, type Side, type Wall, type Walls, type WindowStyle } from './buildingKit';
import { HOME_WINDOWS } from '../style/buildingColors';
import { TERRACE } from '../style/yardColors';
import { screenToTileRaw } from '@/game/render/IsoTransform';
import { endSide, gardenDoor, type Span } from './recipeParts';
import { WAY } from './roadDrawing';

export type HouseStyle = { top: number; wall: number; second: number; roof: number; door: number; form: number; flip: boolean; variant: number };
/** `along` and `across` the ridge or whatever else gives it a length. */
export type HouseForm<S = HouseStyle> = (k: BuildingKit, axis: Axis, along: Span, across: Span, floors: number, level: number, style: S) => void;

export const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
export const length = ([a, b]: Span): number => b - a;

/** Pools and slabs, which are drawn above the shadow of their home. */
export function layOnGround(k: BuildingKit, draw: () => void): void {
  const from = k.shapes.length;
  draw();
  k.onGround.push(...k.shapes.slice(from));
}

/** Half the width of the door of a house, in px. */
export const HOUSE_DOOR = 2.5;
/** A hedge may cover so much of a door, in tiles: 1 px. */
const SLIP = 1 / 32;

/**
 * The place nearest to `u` for a door, `half` its width as a part of the wall, where the hedge along the street is open: in the
 * middle of every tile. Null if there is none between `from` and `to`, in tiles: the rest of the wall is hidden.
 */
export function doorPlace(w: Wall, u: number, half: number, from = -Infinity, to = Infinity): number | null {
  const [first, last] = [w.along(0), w.along(1)].sort((a, b) => a - b);
  const reach = half * w.tiles;
  const places: number[] = [];
  for (let tile = Math.floor(first); tile < last; tile++) {
    const low = Math.max(first, from, tile + WAY[0] - SLIP) + reach;
    const high = Math.min(last, to, tile + WAY[1] + SLIP) - reach;
    if (low <= high) places.push(Math.min(high, Math.max(low, w.along(u))));
  }
  if (places.length === 0) return null;
  const best = places.reduce((a, b) => (Math.abs(b - w.along(u)) < Math.abs(a - w.along(u)) ? b : a));
  return (best - w.along(0)) / (w.along(1) - w.along(0));
}

/** Windows on both walls of a house with its ridge along `axis`, and doors on these `sides` of it. `hidden`: from there on, in tiles, something stands before the wall. */
export function houseWindows(k: BuildingKit, walls: Walls, axis: Axis, floors: number, storey: number, sides: readonly Side[], door: number, hidden: Partial<Record<Side, number>> = {}, look: Partial<WindowStyle> = {}): void {
  for (const w of both(walls)) wallWindows(k, w, w.side === endSide(axis) ? 20 : 0, floors, storey, sides.includes(w.side) ? door : null, hidden[w.side], look);
}

/** Windows beside a door, unless there is no room for one. */
export function windowsBeside(k: BuildingKit, w: Wall, z0: number, z1: number, row: number, u0: number, u1: number, style: Partial<WindowStyle>): void {
  if (u1 - u0 >= wallPx(w, 3)) k.windows(w, z0, z1, row, { ...HOME_WINDOWS, ...style, u0, u1 });
}

/** At a street a door, and on any other side one of glass to the garden. A small window if the wall never has a door. `half` its width and its height are in px. */
export function doorOrWindow(k: BuildingKit, w: Wall, u: number, half: number, top: number, row: number, door: number | null): void {
  const px = wallPx(w, half);
  if (door === null) {
    k.windows(w, 3, top - 0.5, row + 50, { ...HOME_WINDOWS, u0: u - px, u1: u + px, pitch: 2 * half, fill: 0.8 });
    return;
  }
  gardenDoor(k, w, u, half, top);
  k.atStreet(w.side, () => k.patch(w, u - px, u + px, 0, top, door));
}

/**
 * Slabs before a door, as far as the edge of its tile: a terrace towards the garden, or the way to the street. The garden itself
 * cannot go on with them: it stays at its place when the city is turned, and the doors of the house do not.
 */
export function slabs(k: BuildingKit, w: Wall, u: number): void {
  const { x, y } = screenToTileRaw(w.at(u, 0).x, w.at(u, 0).y);
  const across = w.side === 'SW' ? y : x;
  const out = Math.ceil(across) - across;
  const half = wallPx(w, 4.5);
  const [from, to] = [Math.max(0, u - half), Math.min(1, u + half)];
  layOnGround(k, () => k.poly([w.at(from, 0, 0.02), w.at(to, 0, 0.02), w.at(to, 0, out), w.at(from, 0, out)], TERRACE.base));
}

/** `look`: of its windows. */
export function wallWindows(k: BuildingKit, w: Wall, firstRow: number, floors: number, storey: number, door: number | null, hidden?: number, look: Partial<WindowStyle> = {}): void {
  const high = Math.min(storey - 3, 10);
  const half = wallPx(w, HOUSE_DOOR);
  const place = door === null ? null : doorPlace(w, 0.5, half, undefined, hidden);
  const at = place ?? 0.5;
  windowsBeside(k, w, 3, high, firstRow, 0, at - 0.05 - half, { pitch: 10, ...look });
  windowsBeside(k, w, 3, high, firstRow + 1, at + 0.05 + half, 1, { pitch: 10, ...look });
  if (place !== null) slabs(k, w, place);
  doorOrWindow(k, w, at, HOUSE_DOOR, Math.min(8, storey - 1), firstRow, place === null ? null : door);
  for (let floor = 1; floor < floors; floor++) k.windows(w, storey * floor + 3, storey * floor + high, firstRow + floor + 1, { ...HOME_WINDOWS, ...look });
}

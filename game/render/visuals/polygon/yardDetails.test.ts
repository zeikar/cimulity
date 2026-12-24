import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import type { BuildingType } from '@/game/core/Building';
import { screenToTileRaw } from '@/game/render/IsoTransform';
import { Turn, type Direction } from '@/game/render/turn';
import { drawYardDetails } from './yardDetails';

type Point = { x: number; y: number };

const TYPES: BuildingType[] = ['residential', 'commercial', 'industrial'];
const DIRECTIONS: Direction[] = [0, 1, 2, 3];
const CELLS = Array.from({ length: 400 }, (_, i) => ({ x: i % 20, y: Math.floor(i / 20) }));
const CORNERS = { top: { x: 0, y: 0 }, right: { x: 32, y: 16 }, left: { x: -32, y: 16 } };

/** Everything drawn on one tile with its top corner at (0, 0): points on the outlines, the colours, and the middles of the shadows below bushes. */
function drawn(type: BuildingType, cell: Point, direction: Direction) {
  const points: Point[] = [];
  const colors: number[] = [];
  const shadows: Point[] = [];
  const ellipse = (x: number, y: number, rx: number, ry: number) => {
    for (let i = 0; i < 24; i++) points.push({ x: x + rx * Math.cos((i * Math.PI) / 12), y: y + ry * Math.sin((i * Math.PI) / 12) });
    return pen;
  };
  const style = ({ color }: { color: number }) => { colors.push(color); return pen; };
  const point = (x: number, y: number) => { points.push({ x, y }); return pen; };
  const pen = {
    poly: (flat: number[]) => { for (let i = 0; i < flat.length; i += 2) point(flat[i], flat[i + 1]); return pen; },
    rect: (x: number, y: number, w: number, h: number) => { point(x, y); point(x + w, y); point(x, y + h); return point(x + w, y + h); },
    circle: (x: number, y: number, r: number) => ellipse(x, y, r, r),
    ellipse: (x: number, y: number, rx: number, ry: number) => {
      if (type === 'residential') shadows.push({ x: x - 1, y: y - 1 });
      return ellipse(x, y, rx, ry);
    },
    moveTo: point, lineTo: point, fill: style, stroke: style,
  };
  drawYardDetails(pen as unknown as Graphics, CORNERS, type, cell, direction);
  return { points, colors, shadows };
}

/** How far a point lies outside the diamond of the tile, in px. */
const outside = ({ x, y }: Point) => (Math.abs(x) + 2 * Math.abs(y - 16) - 32) / Math.sqrt(5);

describe('drawYardDetails', () => {
  it.each(TYPES)('%s: stays within 2 px of its own tile, from every side', (type) => {
    for (const cell of CELLS) {
      for (const direction of DIRECTIONS) {
        const { points } = drawn(type, cell, direction);
        expect(points.length).toBeGreaterThan(0);
        expect(Math.max(...points.map(outside)), `${cell.x},${cell.y} from side ${direction}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it.each(TYPES)('%s: differs from tile to tile, but not from side to side', (type) => {
    const looks = CELLS.map((cell) => {
      const [first, ...others] = DIRECTIONS.map((direction) => drawn(type, cell, direction).colors.sort().join());
      for (const other of others) expect(other).toBe(first);
      return first;
    });
    expect(new Set(looks).size).toBeGreaterThan(2);
  });

  it('keeps every plant at its place in the city, and draws the nearer one over the one behind', () => {
    for (const cell of CELLS) {
      const [first, ...others] = DIRECTIONS.map((direction) => {
        const { shadows } = drawn('residential', cell, direction);
        const depths = shadows.map(({ y }) => y);
        expect(depths).toEqual([...depths].sort((a, b) => a - b));
        return shadows.map(({ x, y }) => new Turn(direction, 1, 1).corePoint(screenToTileRaw(x, y)))
          .map(({ x, y }) => `${x.toFixed(6)},${y.toFixed(6)}`).sort();
      });
      expect(first.length).toBeGreaterThan(0);
      for (const other of others) expect(other).toEqual(first);
    }
  });
});

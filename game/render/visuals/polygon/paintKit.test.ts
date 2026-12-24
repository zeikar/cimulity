import { describe, expect, it } from 'vitest';
import type { GraphicsContext } from 'pixi.js';
import { MITER_LIMIT } from '@/game/render/buildingPick';
import type { Shape } from './buildingKit';
import { paintFaces } from './paintKit';

const triangle = (x: number) => [{ x, y: 0 }, { x: x + 5, y: 0 }, { x, y: 5 }];

/** What is painted, polygon by polygon, whatever the number of fills and strokes. */
const painted = (contexts: GraphicsContext[]) => contexts.flatMap(({ instructions }) => instructions.flatMap((instruction) => {
  if (instruction.action === 'texture') return [];
  const { action, data: { path, style } } = instruction;
  // Pixi moves to the end of the last path before it starts the next one.
  return path.instructions.filter(({ action: step }) => step === 'poly').map(({ data: [points, close] }) => ({ action, points, close, color: style.color, alpha: style.alpha, width: 'width' in style ? style.width : null }));
}));

describe('paintFaces', () => {
  const shapes: Shape[] = [
    { points: triangle(0), color: 0xff0000 },
    { points: triangle(10), color: 0xff0000 },
    { points: triangle(20), color: 0xff0000, alpha: 0.5 },
    { points: triangle(30), color: 0x00ff00, outline: true },
    { points: triangle(40), color: 0x00ff00 },
    { points: triangle(50), color: 0x00ff00, line: 1 },
    { points: triangle(60), color: 0x00ff00, line: 1 },
    { points: triangle(70), color: 0x00ff00, line: 2 },
    { points: triangle(80), color: 0xff0000 },
  ];

  it('paints the same points in the same colours and order as every shape by itself', () => {
    expect(painted([paintFaces({ shapes })])).toEqual(painted(shapes.map((shape) => paintFaces({ shapes: [shape] }))));
  });

  it('draws no corner longer than the pointer knows, or the outline of a flat roof ends in needles', () => {
    const limits = paintFaces({ shapes }).instructions.flatMap(({ action, data }) => (action === 'stroke' ? [data.style.miterLimit] : []));
    expect(new Set(limits)).toEqual(new Set([MITER_LIMIT]));
  });

  it('has one fill or stroke for shapes of one look that follow each other', () => {
    // The outline is a stroke of its own.
    expect(paintFaces({ shapes }).instructions).toHaveLength(shapes.length - 2 + 1);
  });
});

import { describe, expect, it } from 'vitest';
import { MINIATURE_VIEW, toolMiniature } from './toolMiniatures';
import { Tool } from '@/game/tools';

describe('toolMiniature', () => {
  it.each(Object.values(Tool))('%s: fits its picture and looks like no other', (tool) => {
    const shapes = toolMiniature(tool);
    const { x, y, size } = MINIATURE_VIEW;
    for (const p of shapes.flatMap((shape) => shape.points)) {
      expect(p.x).toBeGreaterThanOrEqual(x);
      expect(p.x).toBeLessThanOrEqual(x + size);
      expect(p.y).toBeGreaterThanOrEqual(y);
      expect(p.y).toBeLessThanOrEqual(y + size);
    }
    expect(shapes.filter(({ snow }) => snow !== undefined)).toEqual([]);
    const same = Object.values(Tool).filter((other) => JSON.stringify(toolMiniature(other)) === JSON.stringify(shapes));
    expect(same).toEqual([tool]);
  });
});

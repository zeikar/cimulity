import { describe, expect, it } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import type { Drawn } from './BuildingOutline';
import { silhouetteOf } from './buildingPick';
import { ReachRims } from './ReachRims';

const box = (size: number) => silhouetteOf([{ points: [{ x: 0, y: 0 }, { x: size, y: 0 }, { x: size, y: size }, { x: 0, y: size }], outline: true }]);

describe('ReachRims', () => {
  it('has a line only round what is in view, one drawing a look, and keeps none that nobody shows', () => {
    const container = new Container();
    const rims = new ReachRims(container);
    const [house, tower] = [box(20), box(50)];
    const looks = new Map([[1, house], [2, house], [3, tower]]);
    const inView = new Set([1, 2]);
    const drawn = (id: number): Drawn | null => (inView.has(id) ? { body: new Container(), silhouette: looks.get(id)!, standIn: null } : null);
    const draw = (lineScale = 1, ids = new Set(looks.keys())) => {
      rims.render(ids, 0x0000ff, drawn, lineScale);
      return (container.children as Graphics[]).map(({ context }) => context);
    };
    const [first, second, ...others] = draw();
    expect(others).toEqual([]);
    expect(second).toBe(first);
    expect(first.listenerCount('update')).toBe(2);
    // One line of each colour, however many shapes a building has.
    expect(first.instructions).toHaveLength(2);

    inView.add(3);
    const [, , third] = draw();
    expect(third).not.toBe(first);
    expect(draw(1.2)).toEqual([first, first, third]);

    // Another width only at whole steps, and then the old lines are gone.
    const [wide] = draw(2);
    expect(wide).not.toBe(first);
    expect([first.destroyed, third.destroyed]).toEqual([true, true]);

    inView.delete(3);
    expect(draw(2)).toEqual([wide, wide]);
    expect(draw(2, new Set([2]))).toEqual([wide]);
    // Far out, where the whole city is in view, one line has to do.
    const [far] = draw(4);
    expect(far.instructions).toHaveLength(1);
    rims.clear();
    expect(container.children).toHaveLength(0);
    expect([wide.destroyed, far.destroyed]).toEqual([true, true]);
  });

  it('hides the line of a building that one can see through', () => {
    const container = new Container();
    const rims = new ReachRims(container);
    const body = new Container();
    const visible = () => {
      rims.render(new Set([1]), 0x0000ff, () => ({ body, silhouette, standIn: null }), 1);
      return container.children.map((child) => child.visible);
    };
    const silhouette = box(20);
    expect(visible()).toEqual([true]);
    body.alpha = 0.25;
    expect(visible()).toEqual([false]);
    body.alpha = 1;
    expect(visible()).toEqual([true]);
    rims.clear();
  });
});

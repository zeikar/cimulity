import { describe, expect, it } from 'vitest';
import { silhouetteOf } from './buildingPick';
import { tileToScreen } from './IsoTransform';
import { SEE_THROUGH, SeeThrough, type FadeTarget } from './seeThrough';
import { massingBoxFaces } from './visuals/polygon/massingGeometry';

/** A block of one tile, `top` px high, and the opacity it was last given. */
function block(x: number, y: number, top: number) {
  const { left, right, top: roof } = massingBoxFaces({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, top);
  const seen = { opacity: 1, calls: 0 };
  const target: FadeTarget = {
    silhouette: silhouetteOf([left, right, roof].map((points) => ({ points }))),
    at: tileToScreen({ x, y }),
    z: x + y,
    tile: { x, y },
    resize: (height, opacity) => { expect(height).toBe(1); seen.opacity = opacity; seen.calls++; },
  };
  return { target, seen };
}
const middleOf = (x: number, y: number) => tileToScreen({ x: x + 0.5, y: y + 0.5 });

describe('SeeThrough', () => {
  it('fades a tower that hides the tile in hand, not a low building or a tower behind, until the tool moves on', () => {
    const [front, behind, low] = [block(5, 5, 200), block(1, 1, 200), block(4, 4, 60)];
    const targets = () => [front, behind, low].map(({ target }) => target);
    const see = new SeeThrough();
    expect(see.render(targets, [middleOf(3, 3)], null)).toBe(true);
    expect(see.render(targets, [middleOf(3, 3)], null)).toBe(false);
    expect([front, behind, low].map(({ seen }) => seen.opacity)).toEqual([SEE_THROUGH, 1, 1]);
    expect(front.seen.calls).toBe(1);
    expect(targets().map((target) => see.isFaded(target))).toEqual([true, false, false]);
    expect(see.render(targets, [], null)).toBe(true);
    expect(front.seen.opacity).toBe(1);
  });

  it('leaves the building on the tile itself solid', () => {
    const own = block(3, 3, 200);
    new SeeThrough().render(() => [own.target], [middleOf(3, 3)], { x: 3, y: 3 });
    expect(own.seen.calls).toBe(0);
  });

  it('does not look at the buildings without a tool, and leaves one under construction alone', () => {
    const see = new SeeThrough();
    see.render(() => { throw new Error('looked at the buildings'); }, [], null);
    const site = block(5, 5, 200);
    see.render(() => [{ ...site.target, resize: null }], [middleOf(3, 3)], null);
    expect(site.seen.calls).toBe(0);
  });
});

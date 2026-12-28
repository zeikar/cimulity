import { describe, expect, it } from 'vitest';
import { Texture, type GraphicsContext } from 'pixi.js';
import { MITER_LIMIT } from '@/game/render/buildingPick';
import { greyOf } from '@/game/render/dataViewColors';
import { times } from '../style/daylight';
import { BuildingKit, type Shape } from './buildingKit';
import { byLamp, inDaylight, inSnow, onLowBlock } from './lightPicture';
import { greyContext, isAway, paintFaces } from './paintKit';

const triangle = (x: number) => [{ x, y: 0 }, { x: x + 5, y: 0 }, { x, y: 5 }];

/** What is painted, polygon by polygon, whatever the number of fills and strokes. */
const painted = (contexts: GraphicsContext[]) => contexts.flatMap(({ instructions }) => instructions.flatMap((instruction) => {
  if (instruction.action === 'texture') return [];
  const { action, data: { path, style } } = instruction;
  // Pixi moves to the end of the last path before it starts the next one.
  return path.instructions.filter(({ action: step }) => step === 'poly').map(({ data: [points, close] }) => ({ action, points, close, color: style.color, alpha: style.alpha, width: 'width' in style ? style.width : null }));
}));

/** A face from its corners [x, y]. */
const face = (...points: [number, number][]) => points.map(([x, y]) => ({ x, y }));
const [LEFT_WALL, RIGHT_WALL] = [face([0, 0], [20, 10], [20, 40], [0, 30]), face([20, 10], [40, 0], [40, 30], [20, 40])];

it('knows the walls that face away from the sun by their form alone', () => {
  const away = {
    'a left wall': LEFT_WALL,
    'the left end wall of a gable': face([0, 0], [10, -10], [20, 10], [20, 40], [0, 30]),
    'a left wall of a tower that tapers': face([4, 0], [18, 7], [20, 70], [0, 60]),
  };
  const others = {
    'a right wall': RIGHT_WALL,
    'the right end wall of a gable': face([20, 10], [30, -10], [40, 0], [40, 30], [20, 40]),
    'a right wall of a tower that tapers': face([22, 7], [36, 0], [40, 60], [20, 70]),
    'a flat roof': face([0, 0], [20, -10], [40, 0], [20, 10]),
    'the left slope of a roof': face([0, 0], [10, -14], [30, -4], [20, 10]),
    'a window on a front without depth': face([0, 0], [10, 0], [10, 10], [0, 10]),
  };
  expect(Object.entries({ ...away, ...others }).filter(([, points]) => isAway({ points })).map(([name]) => name)).toEqual(Object.keys(away));
  // Glass says it itself.
  expect([isAway({ points: LEFT_WALL, side: 'sun' }), isAway({ points: RIGHT_WALL, side: 'shade' })]).toEqual([false, true]);
});

it.each([3, 4, 5, 6, 8, 10])('has a round body with %d edges to each half in the light on the right and in the shade on the left', (n) => {
  // A chimney, one that tapers and a funnel.
  for (const [below, above] of [[0.1, 0.1], [0.14, 0.08], [0.08, 0.14]]) {
    const k = new BuildingKit('normal', 0);
    k.round(0.5, 0.5, [[0, below, 0xcb8a6e], [40, above, 0xcb8a6e]], 0x333333, n);
    expect(k.shapes.slice(0, 3).map(isAway), `${below} to ${above}`).toEqual([true, false, false]);
  }
});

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

  const alone = (of: Shape[]) => painted(of.map((shape) => paintFaces({ shapes: [shape] })));

  it('paints the same points in the same colours as every shape by itself', () => {
    const sorted = (list: unknown[]) => list.map((one) => JSON.stringify(one)).sort();
    expect(sorted(painted([paintFaces({ shapes })]))).toEqual(sorted(alone(shapes)));
  });

  it('draws no corner longer than the pointer knows, or the outline of a flat roof ends in needles', () => {
    const limits = paintFaces({ shapes }).instructions.flatMap(({ action, data }) => (action === 'stroke' ? [data.style.miterLimit] : []));
    expect(new Set(limits)).toEqual(new Set([MITER_LIMIT]));
  });

  it('has one fill or stroke for shapes of one look, also with others between them', () => {
    // Two reds, one of them half clear, a green with its outline and one without, and two widths of line.
    expect(paintFaces({ shapes }).instructions).toHaveLength(7);
  });

  const lights = (context: GraphicsContext) => context.instructions.flatMap(({ action, data }) => (action === 'texture' ? [] : [data.style.matrix]));

  it('gives every colour the light of the day, a plant and a park that of the ground, but nothing that has a light of its own', () => {
    const [wall, plant, sign, pane] = [{ points: triangle(0), color: 0xffeecc }, { points: triangle(10), color: 0x84b442 }, { points: triangle(20), color: 0xff0000, lit: true as const }, { points: triangle(30), color: 0xffdc86, lamp: 3 }];
    const [built, leaf, ground] = [inDaylight(0xffeecc), inDaylight(0x84b442), inDaylight(0xffeecc, true)].map(({ matrix }) => matrix);
    expect(new Set([built, leaf, ground]).size).toBe(3);
    expect(lights(paintFaces({ shapes: [wall, plant, sign, pane] }))).toEqual([built, leaf, null, byLamp(0, 3).matrix]);
    expect(lights(paintFaces({ shapes: [wall] }, 'park'))).toEqual([ground]);
  });

  it('gives the two sides of a building lights of their own, so fills of one colour on both stay apart', () => {
    const wall = 0xffeecc;
    const sides = [LEFT_WALL, RIGHT_WALL].map((points) => ({ points, color: wall }));
    expect(lights(paintFaces({ shapes: sides }))).toEqual([inDaylight(wall, false, true).matrix, inDaylight(wall).matrix]);
    const panes = (['shade', 'sun'] as const).map((side, i) => ({ points: sides[i].points, color: 0x88aacc, glass: true as const, side }));
    expect(lights(paintFaces({ shapes: panes }))).toEqual([inDaylight(0x88aacc, false, true).matrix, inDaylight(0x88aacc, false, false, true).matrix]);
    expect(paintFaces({ shapes: [sides[0], sides[1], ...sides] }).instructions).toHaveLength(2);
    // A park and a low block lie in one light.
    for (const [whole, light] of [['park', inDaylight(wall, true)], ['block', onLowBlock(wall, 'block')], ['plate', onLowBlock(wall, 'plate')]] as const) {
      expect(new Set(lights(paintFaces({ shapes: sides }, whole)))).toEqual(new Set([light.matrix]));
    }
  });

  it('has no light, no lamps and no snow in grey, for a tint that is an answer', () => {
    const drawn = paintFaces({ shapes: [{ points: triangle(0), color: 0xffeecc, outline: true }, { points: triangle(30), color: 0xffdc86, lamp: 3 }, { points: triangle(60), color: 0xfbf6ee, snow: 2 }] });
    expect(lights(drawn).slice(2)).toEqual([byLamp(0, 3).matrix, inSnow(0, 2).matrix]);
    const grey = greyContext(drawn);
    expect(grey.instructions.map(({ action, data }) => action !== 'texture' && data.style.texture === Texture.WHITE)).toEqual([true, true]);
    expect(lights(greyContext(drawn, 0xff8000))).toEqual(lights(drawn).slice(0, 2));
  });

  it('has the grey of its leaves for a plant, not the white of its fill', () => {
    const [leaf, wall] = [0x84b442, 0xffeecc];
    const drawn = paintFaces({ shapes: [{ points: triangle(0), color: leaf }] });
    expect(painted([greyContext(drawn)]).map(({ color }) => color)).toEqual([greyOf(leaf)]);
    const tinted = greyContext(drawn, 0xff8000);
    expect(painted([tinted]).map(({ color }) => color)).toEqual([times(greyOf(leaf), 0xff8000)]);
    expect(lights(tinted)).toEqual([inDaylight(wall, true).matrix]);
  });

  it('keeps the order of shapes that lie on each other', () => {
    const [red, green] = [0xff0000, 0x00ff00];
    const pile: Shape[] = [{ points: triangle(0), color: red }, { points: triangle(2), color: green }, { points: triangle(3), color: red }, { points: triangle(20), color: green }];
    // The last one lies on nothing, so it joins the first green one.
    expect(painted([paintFaces({ shapes: pile })])).toEqual(alone([pile[0], pile[1], pile[3], pile[2]]));
    // A line reaches beyond its points.
    const near: Shape[] = [{ points: triangle(0), color: red }, { points: triangle(6), color: green, line: 3 }, { points: triangle(12), color: red }];
    expect(paintFaces({ shapes: near }).instructions).toHaveLength(3);
  });
});

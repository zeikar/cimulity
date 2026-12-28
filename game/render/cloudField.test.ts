import { describe, expect, it } from 'vitest';
import { cloudDrift, cloudField, type CloudField } from './cloudField';

const DESK = { width: 1440, height: 900 };
/** The window with this point of the map in its middle. */
const at = (x: number, y: number, zoom: number, { width, height } = DESK) =>
  ({ left: x - width / 2 / zoom, right: x + width / 2 / zoom, top: y - height / 2 / zoom, bottom: y + height / 2 / zoom, zoom });
const cells = (screen: { width: number; height: number }) => {
  const { width, height } = cloudField(at(0, 0, 0.25, screen), screen);
  return (screen.width / width) * (screen.height / height);
};

describe('cloudField', () => {
  it('leaves the clouds where they are when the window gets another size', () => {
    const hour = cloudDrift(3600, DESK);
    const view = (width: number, height: number) => cloudField(at(500, 1000, 0.25, { width, height }), { width, height });
    // One that is in view at first.
    const cloud = Math.floor(view(1440, 900).middle.x - hour);
    const place = (field: CloudField) => (cloud + hour - field.middle.x) * field.width;
    expect(Math.abs(place(view(1400, 900)) - place(view(1440, 900)))).toBeLessThan(20);
    expect(Math.abs(place(view(1440, 840)) - place(view(1440, 900)))).toBeLessThan(20);
  });

  it('moves the clouds with the map, but a little less, and close up less still', () => {
    const follow = (zoom: number) => {
      const [before, after] = [0, 100].map((x) => cloudField(at(x, 0, zoom), DESK));
      return ((after.middle.x - before.middle.x) * after.width) / (100 * zoom);
    };
    expect(follow(0.25)).toBeCloseTo(0.8);
    expect(follow(1)).toBeCloseTo(0.5);
  });

  it('has as many cells in the window of a phone and in a large one', () => {
    expect(cells({ width: 390, height: 844 })).toBeCloseTo(cells(DESK));
    expect(cells({ width: 2560, height: 1440 })).toBeCloseTo(cells(DESK));
  });

  it('takes four minutes for the width of the window, and does not jump when the player zooms', () => {
    for (const screen of [DESK, { width: 390, height: 844 }]) {
      expect(cloudDrift(240, screen) * cloudField(at(0, 0, 0.25, screen), screen).width).toBeCloseTo(screen.width);
    }
    const [far, near] = [0.25, 1].map((zoom) => cloudField(at(500, -300, zoom), DESK));
    expect(near.middle.x).toBeCloseTo(far.middle.x);
    expect(near.middle.y).toBeCloseTo(far.middle.y);
    expect(near.width).toBeCloseTo(far.width * 2.5);
  });
});

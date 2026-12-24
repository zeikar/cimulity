import { describe, expect, it } from 'vitest';
import { BUILT_LIGHT, GROUND_LIGHT, dusk, duskOnGround } from './evening';
import { HOME_WALLS } from './buildingColors';
import { LAWN, LEAF, LEAF_2 } from './sharedColors';

describe('the light of the evening', () => {
  it('is that of its two colours on white, and leaves black as it is', () => {
    expect([dusk(0xffffff), duskOnGround(0xffffff)]).toEqual([BUILT_LIGHT, GROUND_LIGHT]);
    expect([dusk(0), duskOnGround(0)]).toEqual([0, 0]);
    expect(duskOnGround(0xff8000)).toBe(0xbc6000);
  });

  it('takes a plant on a building for a part of the ground, but no wall', () => {
    for (const plant of [LAWN, LEAF.light, LEAF.shade, LEAF_2.light]) expect(dusk(plant)).toBe(duskOnGround(plant));
    for (const wall of HOME_WALLS.flat()) expect(dusk(wall)).not.toBe(duskOnGround(wall));
  });
});

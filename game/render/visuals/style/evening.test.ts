import { expect, it } from 'vitest';
import { GROUND_LIGHT, duskOnGround } from './evening';

it('gives white the colour of the light on the ground, and leaves black as it is', () => {
  expect([duskOnGround(0xffffff), duskOnGround(0)]).toEqual([GROUND_LIGHT, 0]);
});

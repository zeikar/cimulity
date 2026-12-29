import { describe, expect, it } from 'vitest';
import { SIDES } from '@/game/core/openLand';
import { Turn } from '@/game/render/turn';
import type { Direction } from '@/game/render/turn';
import { tileToScreen } from '@/game/render/IsoTransform';
import { chooseText, cornerOf, tractText } from './landText';

describe('landText', () => {
  it('names each side by the corner of the screen where the map has it, from all four sides', () => {
    const [middle, beside] = [{ x: 32, y: 32 }, { north: { x: 32, y: -16 }, east: { x: 80, y: 32 }, south: { x: 32, y: 80 }, west: { x: -16, y: 32 } }];
    for (const direction of [0, 1, 2, 3] as Direction[]) for (const side of SIDES) {
      const turn = new Turn(direction, 64, 64);
      const [from, to] = [middle, beside[side]].map((at) => tileToScreen(turn.point(at)));
      expect(cornerOf(side, direction)).toBe(`${to.y < from.y ? 'Upper' : 'Lower'} ${to.x < from.x ? 'left' : 'right'}`);
    }
  });

  it('says what lies there, or why it stays closed', () => {
    expect(tractText({ hasHills: true, water: 'river', closed: null })).toBe('Hills and a river.');
    expect(tractText({ hasHills: false, water: 'lakes', closed: null })).toBe('Flat land and lakes.');
    expect(tractText({ hasHills: false, water: null, closed: null })).toBe('Flat land.');
    expect(tractText({ hasHills: false, water: 'coast', closed: 'sea' })).toBe('Open sea.');
    expect(tractText({ hasHills: true, water: null, closed: 'ships' })).toBe('Your ships come from here.');
  });

  it('asks for a side while there is one to open', () => {
    expect(chooseText([{ closed: 'sea' }, { closed: null }])).toBe('Choose a side to see what is there.');
    expect(chooseText([{ closed: 'sea' }, { closed: 'ships' }])).toBe('No side can be opened now.');
  });
});

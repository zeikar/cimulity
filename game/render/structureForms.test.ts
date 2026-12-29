import { describe, expect, it } from 'vitest';
import { createRng } from '../core/prng';
import type { StructureType } from '../core/StructureMap';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { formsOf, type Standing } from './structureForms';
import { drawingKey, ghostsOf, placeOf } from './structureLook';
import { Turn, type Direction } from './turn';
import { formCount } from './visuals/polygon/civicBuildings';

const SIZE = 64;
const TYPES: StructureType[] = ['hospital', 'school', 'fire_station', 'police_station', 'power_plant'];

const far = ({ anchor: a }: Standing, { anchor: b }: Standing) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

function build(world: World, type: StructureType, x: number, y: number) {
  const size = type === 'water_tower' ? 1 : 2;
  const footprint = Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size) }));
  return world.getStructureMap().addStructure({ type, footprint, anchor: footprint[0] });
}

describe('formsOf', () => {
  it.each(TYPES)('never gives a new %s the form of the nearest one, and changes none that stand', (type) => {
    const random = createRng(51);
    const at = () => Math.floor(random() * (SIZE - 2));
    for (let round = 0; round < 40; round++) {
      const all: Standing[] = [];
      let before: ReadonlyMap<number, number> = new Map();
      for (let id = 0; id < 13; id++) {
        const next: Standing = { id: id * 3, type, anchor: { x: at(), y: at() } };
        const others: Standing[] = TYPES.filter((other) => other !== type).map((other, i) => ({ id: id * 3 + i, type: other, anchor: next.anchor }));
        const forms = formsOf(type, [next, ...others, ...all], formCount(type));
        for (const [one, form] of before) expect(forms.get(one)).toBe(form);
        if (all.length > 0) {
          const least = Math.min(...all.map((one) => far(one, next)));
          const nearest = all.filter((one) => far(one, next) === least);
          expect(nearest.some((one) => forms.get(one.id) !== forms.get(next.id))).toBe(true);
        }
        all.push(next);
        before = forms;
      }
      expect(new Set(before.values()).size).toBe(formCount(type));
    }
  });

  it('follows a building that stands elsewhere now, though it was asked for the same ids before', () => {
    const [a, b, c] = [0, 10, 20].map((x, id): Standing => ({ id, type: 'fire_station', anchor: { x, y: 0 } }));
    expect(formsOf('fire_station', [a, b, c], 2).get(2)).toBe(0);
    expect(formsOf('fire_station', [a, b, { ...c, anchor: { x: 0, y: 2 } }], 2).get(2)).toBe(1);
  });
});

describe('the form of a building', () => {
  it('is the same from every side, and that of its preview', () => {
    const random = createRng(7);
    const world = new World(SIZE, SIZE, { regenerate: false });
    const types: StructureType[] = [...TYPES, 'water_tower'];
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const [type, x, y] = [types[i % types.length], Math.floor(random() * (SIZE - 2)), Math.floor(random() * (SIZE - 2))];
      const views = ([0, 1, 2, 3] as Direction[]).map((direction) => seenFrom(world, new Turn(direction, SIZE, SIZE)));
      const ghosts = views.map((view) => ghostsOf(view, { type, anchors: [{ x, y }], refused: false })[0]);
      const built = build(world, type, x, y);
      if (built === null) continue;
      const looks = views.map((view) => { const one = view.getStructureMap().getStructure(built.id)!; return { one, place: placeOf(view, one) }; });
      expect(new Set(looks.map(({ place }) => place.form)).size).toBe(1);
      expect(looks.map(({ one, place }) => drawingKey(one, place))).toEqual(ghosts.map((ghost) => drawingKey(ghost, ghost.place)));
      seen.add(`${type} ${looks[0].place.form}`);
    }
    expect(seen.size).toBe(types.reduce((sum, type) => sum + formCount(type), 0));
  });
});

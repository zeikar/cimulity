/** Which of the forms of its type a building gets that stands more than once in a city: a hospital, a coal plant, a central station. Pure. */

import type { Structure, StructureType } from '../core/StructureMap';

export type Standing = Pick<Structure, 'id' | 'type' | 'anchor'>;

const distance = ({ anchor: a }: Standing, { anchor: b }: Standing): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** What was worked out last for each type, and for which buildings: every frame asks for each of them, and hardly ever has one come or gone. */
const known = new Map<StructureType, { count: number; anchors: ReadonlyMap<number, Standing['anchor']>; forms: ReadonlyMap<number, number> }>();

/**
 * The form, from 0 to `count` - 1, of each structure of a type, by its id. It follows from those built before it, because ids count up
 * and are saved: a new one never changes one that stands. After an older one is pulled down, those built later can change, for nothing
 * but the ones that stand says what was there.
 */
export function formsOf(type: StructureType, structures: Iterable<Standing>, count: number): ReadonlyMap<number, number> {
  const all = [...structures].filter((one) => one.type === type);
  const last = known.get(type);
  const stoodThere = ({ id, anchor }: Standing): boolean => {
    const before = last?.anchors.get(id);
    return before?.x === anchor.x && before.y === anchor.y;
  };
  if (last?.count === count && last.anchors.size === all.length && all.every(stoodThere)) return last.forms;
  all.sort((a, b) => a.id - b.id);
  const forms = new Map<number, number>();
  const standing: Standing[] = [];
  for (const next of all) {
    const near = [...standing].sort((a, b) => distance(a, next) - distance(b, next));
    const farAway = (form: number): number => {
      const i = near.findIndex(({ id }) => forms.get(id) === form);
      return i < 0 ? near.length : i;
    };
    const byDistance = Array.from({ length: count }, (_, form) => form).sort((a, b) => farAway(b) - farAway(a));
    // It has to differ from the nearest, and from all to which it is now the nearest itself. With so few forms that is not always possible.
    const rivals = near.filter((one, i) => i === 0 || standing.every((other) => other === one || distance(other, one) > distance(next, one)));
    const taken = new Set(rivals.map(({ id }) => forms.get(id)));
    forms.set(next.id, byDistance.find((form) => !taken.has(form)) ?? byDistance[0]);
    standing.push(next);
  }
  known.set(type, { count, anchors: new Map(all.map(({ id, anchor }) => [id, anchor])), forms });
  return forms;
}

/** The same for one that stands or is planned. */
export function formOf(structure: Standing, structures: Iterable<Standing>, count: number): number {
  const all = [structure];
  for (const one of structures) if (one.type === structure.type && one.id !== structure.id) all.push(one);
  return formsOf(structure.type, all, count).get(structure.id)!;
}

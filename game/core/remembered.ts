/** Numbers that take a look at the whole map, and change far less often than they are asked for. */

import type { World } from './World';

/** `count`, but made anew for a city only once `at`, which must change with everything that `count` reads, is another. */
export function remembered<T>(at: (world: World) => string | number, count: (world: World) => T): (world: World) => T {
  const last = new WeakMap<World, { at: string | number; value: T }>();
  return (world) => {
    const now = at(world);
    let known = last.get(world);
    if (known?.at !== now) last.set(world, known = { at: now, value: count(world) });
    return known.value;
  };
}

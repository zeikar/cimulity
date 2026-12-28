import { describe, expect, it } from 'vitest';
import { Turn } from '../../turn';
import { MEADOW_CLOTH } from './parkDrawing';
import { decoHash } from './decorationPlacement';
import { BLOCK_LOOKS, PARK_LOOKS, SIDES_OF_TILE, parkKey, parkLookAt, parkObjectsForCell, parkPlans, type BlockLook, type ParkPlan, type ParkPlans, type Spot } from './parkPlan';

/** All tiles of a rectangle, with ids in the order of its rows. */
const parksIn = (left: number, top: number, w: number, h: number, firstId = 0) =>
  Array.from({ length: w * h }, (_, i) => ({ id: firstId + i, x: left + (i % w), y: top + Math.floor(i / w) }));
/** One letter of a picture for one tile: `#` is a park. */
const drawn = (...rows: string[]) => rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [{ x: x + 10, y: y + 10 }] : []))).map((tile, id) => ({ id, ...tile }));
const level = () => 0;
const noRoad = () => false;
const inTiles = (plan: ParkPlan, [u, v]: Spot) => `${plan.x + u},${plan.y + v}`;

const SHAPES: Record<string, ReturnType<typeof drawn>> = {
  'a strip': drawn('######'), 'two by two': drawn('##', '##'), 'two by three': drawn('###', '###'), 'three by three': drawn('###', '###', '###'),
  'two by six': drawn('######', '######'), 'four by four': parksIn(10, 10, 4, 4), 'an L': drawn('#..', '#..', '###'), 'a T': drawn('#####', '..#..', '..#..'),
  'a ring': drawn('####', '#..#', '#..#', '####'), 'a cross of blocks': drawn('..##..', '..##..', '######', '######', '..##..', '..##..'), 'a large one': parksIn(10, 10, 20, 15),
  'one with a scene behind a corner': drawn('####.#', '######', '###.##'),
  'one with a dent': drawn('#######', '#######', '###..##', '#######', '.######', '####...', '####...'),
};

/** Each path has another end, and from the first tile with a path one gets to all others and to every scene. */
function expectLinked(parks: ReturnType<typeof drawn>, isRoad: (x: number, y: number) => boolean): void {
  const plans = [...parkPlans(parks, level, isRoad).values()];
  // Between two tiles both have the path, or it leads to a street.
  const ends = new Map<string, number>();
  for (const plan of plans) for (const way of plan.ways) ends.set(inTiles(plan, way), (ends.get(inTiles(plan, way)) ?? 0) + 1);
  for (const plan of plans) for (const [dx, dy] of SIDES_OF_TILE) {
    const way: Spot = [0.5 + dx / 2, 0.5 + dy / 2];
    if (!plan.ways.some(([u, v]) => u === way[0] && v === way[1])) continue;
    const next = plans.find(({ x, y }) => x === plan.x + dx && y === plan.y + dy);
    expect(next ? next.part !== undefined || ends.get(inTiles(plan, way)) === 2 : isRoad(plan.x + dx, plan.y + dy)).toBe(true);
  }
  // From the first tile with a path one gets to all others, over scenes that paths lead into.
  const nameOf = ({ x, y, part }: ParkPlan) => (part ? `${x - part.x},${y - part.y}` : `${x},${y}`);
  const links = new Map<string, Set<string>>();
  const link = (a: string, b: string) => { for (const [from, to] of [[a, b], [b, a]]) links.set(from, (links.get(from) ?? new Set()).add(to)); };
  for (const plan of plans) {
    for (const [u, v] of plan.ways) {
      const next = plans.find(({ x, y }) => x === plan.x + 2 * u - 1 && y === plan.y + 2 * v - 1);
      if (next) link(nameOf(plan), nameOf(next));
    }
    if (!plan.part) for (const [, [u, v]] of plan.spurs) link(nameOf(plan), nameOf(plans.find(({ x, y }) => x === Math.floor(plan.x + u) && y === Math.floor(plan.y + v))!));
  }
  const linked = new Set(plans.filter(({ look }) => look !== 'lawn').map(nameOf));
  const reached = [[...linked][0]];
  for (const at of reached) for (const next of links.get(at) ?? []) if (!reached.includes(next)) reached.push(next);
  expect(new Set(reached)).toEqual(linked);
}

describe('parkLookAt', () => {
  it('gives parks up to six tiles apart along a street different looks, and all of them about as often', () => {
    const count = new Map<string, number>();
    for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) {
      const look = parkLookAt(x, y);
      count.set(look, (count.get(look) ?? 0) + 1);
      for (const d of [1, 2, 3, 4, 5, 6]) expect([parkLookAt(x + d, y), parkLookAt(x, y + d)]).not.toContain(look);
    }
    expect(new Set(count.keys())).toEqual(new Set(PARK_LOOKS));
    for (const n of count.values()) expect(Math.abs(n / 512 - 1)).toBeLessThan(0.3);
  });
});

describe('parkPlans', () => {
  it('leaves a park of one tile the look of its place, without a path, also beside a street', () => {
    const plans = parkPlans([{ id: 3, x: 7, y: 7 }, { id: 4, x: 8, y: 8 }], level, () => true);
    for (const plan of plans.values()) expect(plan).toMatchObject({ look: parkLookAt(plan.x, plan.y), ways: [], spurs: [], joins: [false, false, false, false] });
  });

  it('makes one scene of four in a square, wherever it begins, and a path of a fifth one beside it', () => {
    for (const [left, top] of [[4, 4], [5, 4], [4, 5], [5, 5]]) {
      const plans = parkPlans([...parksIn(left, top, 2, 2), { id: 9, x: left + 2, y: top }], level);
      const block = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => plans.get(parkKey(left + dx, top + dy))!);
      expect(block.map(({ part }) => part)).toEqual([{ x: 0, y: 0, size: 2 }, { x: 1, y: 0, size: 2 }, { x: 0, y: 1, size: 2 }, { x: 1, y: 1, size: 2 }]);
      expect(new Set(block.map(({ look }) => look)).size).toBe(1);
      expect(BLOCK_LOOKS).toContain(block[0].look);
      expect(plans.get(parkKey(left + 2, top))).toMatchObject({ look: 'walk', ways: [[0, 0.5]] });
      expect(block[0].joins).toEqual([false, true, true, false]);
    }
  });

  it('makes no scene of a row, nor of four that are not at one height, which are two parks', () => {
    const parts = (plans: ParkPlans) => [...plans.values()].filter(({ part }) => part);
    expect(parts(parkPlans(parksIn(4, 4, 6, 1), level))).toEqual([]);
    const apart = parkPlans(parksIn(4, 4, 2, 2), (x) => (x === 5 ? 1 : 0));
    expect(parts(apart)).toEqual([]);
    for (const { joins, beside } of apart.values()) expect([joins[1], joins[3], beside.length]).toEqual([false, false, 6]);
  });

  it('makes a great lake in a park that has room for a way round it, in every second one that just has it, and one alone for some tiles', () => {
    const lakes = (w: number, h: number, left = 10, top = 10) => [...parkPlans(parksIn(left, top, w, h), level).values()].filter(({ part }) => part?.size === 3);
    expect(lakes(4, 9)).toEqual([]);
    const smallest = Array.from({ length: 100 }, (_, i) => ({ left: i % 10, top: Math.floor(i / 10) })).map(({ left, top }) => lakes(5, 5, left, top).map(({ x, y }) => [x - left, y - top]));
    const found = smallest.filter(({ length }) => length > 0);
    for (const tiles of found) expect(tiles).toEqual([1, 2, 3].flatMap((y) => [1, 2, 3].map((x) => [x, y])));
    expect(Math.abs(found.length - 50)).toBeLessThan(15);
    const streets = parkPlans([...parksIn(10, 10, 5, 5), ...parksIn(16, 10, 5, 5, 25), ...parksIn(10, 16, 5, 5, 50), ...parksIn(16, 16, 5, 5, 75)], level);
    expect([...streets.values()].filter(({ part }) => part?.size === 3).length).toBeLessThanOrEqual(9);
    expect(lakes(10, 8)).toHaveLength(9);
    expect(lakes(20, 15).length).toBeGreaterThan(9);
  });

  it.each(Object.entries(SHAPES))('links everything in %s: each path has another end, and every scene is reached', (_, parks) => {
    for (const isRoad of [noRoad, (x: number, y: number) => y === 9 || x === 9]) expectLinked(parks, isRoad);
  });

  it('links everything in parks with holes, whatever the order in which they were built', () => {
    for (let n = 0; n < 600; n++) {
      const whole = parksIn(10, 10, 2 + (n % 7), 2 + (Math.floor(n / 7) % 7)).filter(({ id }) => decoHash(id, n, 1) % 100 > 20).map((tile) => ({ ...tile, id: n % 3 ? tile.id : decoHash(tile.id, n, 2) }));
      const plans = parkPlans(whole, level);
      // Only what hangs together, as one park.
      const found = [...plans.values()].slice(0, 1);
      for (const { x, y, joins } of found) SIDES_OF_TILE.forEach(([dx, dy], i) => { const next = plans.get(parkKey(x + dx, y + dy)); if (joins[i] && !found.includes(next!)) found.push(next!); });
      const park = whole.filter(({ x, y }) => found.includes(plans.get(parkKey(x, y))!));
      if (park.length > 1) expectLinked(park, noRoad);
    }
  });

  it('has gates to a street, and hedges only at the outer edge', () => {
    const plans = parkPlans(drawn('######'), level, (_, y) => y === 9);
    const gates = [...plans.values()].flatMap((plan) => plan.ways.filter(([, v]) => v === 0));
    expect(gates.length).toBeGreaterThan(1);
    expect(plans.get(parkKey(12, 10))!.joins).toEqual([false, true, false, true]);
    const [first] = parkPlans(drawn('##', '##'), level, (_, y) => y === 9).values();
    expect(first.spurs).toEqual([[[1, 0], [1, 1]]]);
    expect(first.beside).toHaveLength(8);
  });

  it('leaves lawns without paths where a park is wide, and has more ground without a scene than with one', () => {
    const looks = [...parkPlans(parksIn(10, 10, 20, 15), level).values()].map(({ look, part }) => (part ? 'scene' : look));
    expect(looks.filter((look) => look === 'scene').length).toBeLessThan(150);
    expect(looks.filter((look) => look === 'lawn').length).toBeGreaterThan(10);
  });

  it('never changes a scene when others are added, unless a great lake takes its place', () => {
    // From the middle outwards and then all round, so that squares overlap in every way.
    const order = parksIn(0, 0, 9, 9).sort((a, b) => Math.hypot(a.x - 4, a.y - 4) - Math.hypot(b.x - 4, b.y - 4) || a.id - b.id).map(({ x, y }, id) => ({ id, x, y }));
    const lakes = (plans: ParkPlans) => [...plans.values()].filter(({ part }) => part?.size === 3).length;
    let before = parkPlans([], level);
    let changes = 0;
    for (let n = 1; n <= order.length; n++) {
      const now = parkPlans(order.slice(0, n), level);
      if (lakes(now) !== lakes(before)) changes++;
      else for (const [key, { look, part }] of before) if (part) expect(now.get(key)).toMatchObject({ look, part });
      before = now;
    }
    expect(changes).toBe(1);
  });

  it('changes nothing far from a tile that is added or taken away', () => {
    const whole = parksIn(10, 10, 20, 6);
    const all = parkPlans(whole, level);
    const [last] = whole.slice(-1);
    const { look, ways } = all.get(parkKey(12, 12))!;
    for (const less of [whole.slice(0, -1), whole.filter(({ x, y }) => x !== 29 || y !== 12)]) {
      const plans = parkPlans(less, level);
      expect(plans.get(parkKey(12, 12))).toMatchObject({ look, ways });
      const changed = [...plans].filter(([key, plan]) => plan.look !== all.get(key)!.look || String(plan.ways) !== String(all.get(key)!.ways)).map(([, plan]) => plan);
      for (const { x } of changed) expect(last.x - x).toBeLessThan(10);
    }
  });

  it('keeps the scenes of two parks that only meet at a corner, at a step, or across a street', () => {
    const scenes = (plans: ParkPlans) => [...plans.values()].filter(({ part }) => part).length;
    for (let i = 0; i < 40; i++) {
      const own = parksIn(4 + i, 5, 2, 2);
      const { look } = parkPlans(own, level).get(parkKey(4 + i, 5))!;
      expect(scenes(parkPlans([...own, ...parksIn(6 + i, 7, 2, 2, 9)], level))).toBe(8);
      expect(scenes(parkPlans([...own, ...parksIn(6 + i, 5, 2, 2, 9)], (x) => (x < 6 + i ? 0 : 1)))).toBe(8);
      // A larger one with a great lake or without.
      expect(parkPlans([...own, ...parksIn(8 + i, 5, 5, 5, 9)], level).get(parkKey(4 + i, 5))!.look).toBe(look);
    }
  });

  it('changes few other scenes when a tile of one is taken away, and none on the other side of the park', () => {
    const whole = parksIn(10, 10, 17, 11);
    const firsts = (plans: ParkPlans) => [...plans.values()].filter(({ part }) => part && part.x + part.y === 0);
    const all = parkPlans(whole, level);
    let [tries, changed] = [0, 0];
    for (const tile of whole) {
      const hit = all.get(parkKey(tile.x, tile.y))!;
      if (hit.part?.size !== 2) continue;
      tries++;
      const after = parkPlans(whole.filter((other) => other !== tile), level);
      for (const { x, y, look, part } of firsts(all)) {
        if (x === hit.x - hit.part.x && y === hit.y - hit.part.y) continue;
        const now = after.get(parkKey(x, y))!;
        if (now.look === look && now.part?.size === part!.size && now.part.x + now.part.y === 0) continue;
        changed++;
        expect(Math.max(Math.abs(x - tile.x), Math.abs(y - tile.y))).toBeLessThan(13);
      }
    }
    expect(tries).toBeGreaterThan(40);
    expect(changed / tries).toBeLessThan(2);
  });

  it('gives scenes side by side different looks, and all of them over a city', () => {
    const plans = parkPlans(parksIn(0, 0, 24, 24), level);
    const firsts = [...plans.values()].filter(({ part }) => part?.size === 2 && part.x + part.y === 0);
    for (const a of firsts) for (const b of firsts) if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 3.5) expect([a.look, a.x, a.y]).not.toEqual([b.look, a.x, a.y]);
    const apart = parkPlans(Array.from({ length: 144 }, (_, i) => parksIn((i % 12) * 5, Math.floor(i / 12) * 5, 2, 2, i * 4)).flat(), level);
    for (const all of [[...plans.values()].filter(({ part }) => part), [...apart.values()]]) expect(new Set(all.map(({ look }) => look))).toEqual(new Set(BLOCK_LOOKS));
  });
});

describe('parkObjectsForCell', () => {
  const alone = Array.from({ length: 64 }, (_, id) => ({ id, x: id % 8, y: Math.floor(id / 8) }))
    .map((park) => ({ id: park.id, plan: parkPlans([park], level).get(parkKey(park.x, park.y))! }));
  /** One of each look. */
  const large = BLOCK_LOOKS.map((look) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y], id) => ({ id, plan: { ...alone[0].plan, x, y, look: look as BlockLook, part: { x, y, size: 2 } } })));
  const joined = Object.values(SHAPES).map((parks) => [...parkPlans(parks, level).values()].map((plan, id) => ({ id, plan })));

  it('gives every object its own key and place', () => {
    for (const { id, plan } of [...alone, ...large.flat(), ...joined.flat()]) {
      const slots = parkObjectsForCell(id, plan);
      expect(slots.map(({ key }) => key)).toEqual(slots.map((_, i) => `park:${id}:${i}`));
      expect(new Set(slots.map(({ dx, dy }) => `${dx},${dy}`)).size).toBe(slots.length);
      expect(parkObjectsForCell(id, plan)).toEqual(slots);
      for (const { dx, dy } of slots) expect(Math.abs(dx) / 32 + Math.abs(dy) / 16).toBeLessThan(1 + 1e-9);
    }
  });

  it('has one fir in every park on its own and one in every scene, for the lights in winter', () => {
    const firs = (parks: typeof alone) => parks.flatMap(({ id, plan }) => parkObjectsForCell(id, plan)).filter(({ kind }) => kind === 'fir').length;
    for (const park of alone) expect(firs([park])).toBe(1);
    for (const parks of large) expect(firs(parks)).toBe(1);
    for (const parks of joined) expect(firs(parks)).toBeGreaterThan(0);
  });

  it('has no tree right in front of the centre of a park on its own, from whichever side', () => {
    for (const { id, plan } of alone) {
      // A grove has nothing in its centre, and a maze has its fir there.
      if (plan.look === 'grove' || plan.look === 'maze') continue;
      const trees = parkObjectsForCell(id, plan).filter(({ kind }) => kind !== 'reeds');
      for (const direction of [0, 1, 2, 3] as const) {
        for (const { dx, dy } of trees) expect(Math.abs(new Turn(direction, 9, 9).offset({ x: dx, y: dy }).x)).toBeGreaterThan(9);
      }
    }
  });

  it('has no tree on the line through what stands in the middle of a large scene, from whichever side', () => {
    // The pitch has nothing high in its middle, and the meadow a tree.
    for (const { id, plan } of large.flat()) for (const { kind, dx, dy } of plan.look === 'pitch' || plan.look === 'meadow' ? [] : parkObjectsForCell(id, plan)) {
      if (['bench', 'bush', 'willow'].includes(kind)) continue;
      const [u, v] = [plan.part.x - 0.5, plan.part.y - 0.5];
      const fromMiddle = { x: dx + (u - v) * 32, y: dy + (u + v) * 16 };
      for (const direction of [0, 1, 2, 3] as const) expect([plan.look, kind, Math.abs(new Turn(direction, 9, 9).offset(fromMiddle).x) > 18]).toEqual([plan.look, kind, true]);
    }
  });

  it('has a lamp in every park with paths, wherever it lies, some tiles from the next one', () => {
    for (const [w, h] of [[2, 1], [3, 3], [2, 6], [5, 5], [8, 8]]) for (let i = 0; i < 24; i++) {
      const plans = [...parkPlans(parksIn(10 + 2 * i, 10 + (i % 7), w, h), level).values()];
      const lamps = plans.filter((plan, id) => parkObjectsForCell(id, plan).some(({ kind }) => kind === 'lamp'));
      expect(lamps.length).toBeGreaterThan(0);
      for (const a of lamps) for (const b of lamps) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThan(2);
      // None is left dark: a path is never far from one.
      if (w > 4) for (const { x, y, look } of plans) if (look === 'walk') expect(Math.min(...lamps.map((lamp) => Math.max(Math.abs(lamp.x - x), Math.abs(lamp.y - y))))).toBeLessThan(6);
    }
  });

  it('has no trunk on the cloth on a meadow, which does not turn with the trees', () => {
    const meadow = large[BLOCK_LOOKS.indexOf('meadow')];
    for (const { id, plan } of meadow) for (const { kind, dx, dy } of parkObjectsForCell(id, plan)) for (const direction of [0, 1, 2, 3] as const) {
      const [u, v] = [plan.part.x - 0.5, plan.part.y - 0.5];
      const at = new Turn(direction, 9, 9).offset({ x: dx + (u - v) * 32, y: dy + (u + v) * 16 });
      // Back to tiles from the corner of the scene.
      const [x, y] = [1 + (at.y / 16 + at.x / 32) / 2, 1 + (at.y / 16 - at.x / 32) / 2];
      const [left, top] = MEADOW_CLOTH;
      expect([kind, direction, x < left - 0.05 || x > left + 0.35 || y < top - 0.05 || y > top + 0.35]).toEqual([kind, direction, true]);
    }
  });

  it('has no bench behind the roof of a carousel or on a path, from whichever side', () => {
    const count = (plans: readonly ParkPlan[]) => plans.flatMap((plan, id) => parkObjectsForCell(id, plan).filter(({ kind }) => kind === 'bench').map(({ dx, dy }) => {
      const [u, v] = [plan.part!.x - 0.5, plan.part!.y - 0.5];
      for (const direction of [0, 1, 2, 3] as const) expect(Math.abs(new Turn(direction, 9, 9).offset({ x: dx + (u - v) * 32, y: dy + (u + v) * 16 }).x)).toBeGreaterThan(21);
    })).length;
    for (const look of ['fair', 'garden'] as const) {
      const scene = large[BLOCK_LOOKS.indexOf(look)].map(({ plan }) => plan);
      expect(count(scene)).toBe(4);
      // A path from the west.
      expect(count(scene.map((plan) => ({ ...plan, spurs: [[[-plan.part!.x, 1 - plan.part!.y], [1 - plan.part!.x, 1 - plan.part!.y]]] })))).toBe(3);
    }
  });

  it('puts nothing on a path', () => {
    for (const { id, plan } of joined.flat()) {
      if (plan.look !== 'walk') continue;
      for (const { kind, dx, dy } of parkObjectsForCell(id, plan)) {
        const [u, v] = [(dx / 32 + dy / 16 + 1) / 2, (dy / 16 - dx / 32 + 1) / 2];
        const lines = [...plan.ways.map((way) => [way, [0.5, 0.5]] as const), ...plan.spurs];
        for (const [[u0, v0], [u1, v1]] of plan.ways.length === 2 && Math.abs(plan.ways[0][0] - plan.ways[1][0]) === 0.5 ? plan.spurs : lines) {
          const t = Math.min(1, Math.max(0, ((u - u0) * (u1 - u0) + (v - v0) * (v1 - v0)) / ((u1 - u0) ** 2 + (v1 - v0) ** 2)));
          expect([kind, Math.hypot(u - u0 - t * (u1 - u0), v - v0 - t * (v1 - v0)) > 0.15]).toEqual([kind, true]);
        }
      }
    }
  });

  it('comes in every look', () => {
    expect(new Set(alone.map(({ plan }) => plan.look))).toEqual(new Set(PARK_LOOKS));
    const kinds = new Set(alone.flatMap(({ id, plan }) => parkObjectsForCell(id, plan).map(({ kind }) => kind)));
    expect(kinds).toEqual(new Set(['fir', 'tree0', 'tree1', 'oak', 'birch', 'bench', 'reeds']));
    expect(joined.flat().flatMap(({ id, plan }) => parkObjectsForCell(id, plan)).map(({ kind }) => kind)).toEqual(expect.arrayContaining(['lamp', 'bench', 'bush', 'willow']));
  });
});

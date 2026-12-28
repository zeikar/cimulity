import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/prng';
import { roadAutoTile } from '../roadAutoTile';
import { turnedGround } from '../structureLook';
import { NOT_TURNED, Turn, type Direction } from '../turn';
import { drawCivicBuilding } from '../visuals/polygon/civicBuildings';
import { pavementObjects } from '../visuals/polygon/decorationPlacement';
import { fracToLocal, type Point } from '../visuals/polygon/massingGeometry';
import { parkKey, parkObjectsForCell, parkPlans, type ParkPlan, type ParkPlans } from '../visuals/polygon/parkPlan';
import { PAVEMENT } from '../visuals/style/groundColors';
import { LEAF, PARK_COLORS } from '../visuals/style/sharedColors';
import { TERRACE } from '../visuals/style/yardColors';
import { FootTraffic, pointOn, walkerOpacity, type Pavements, type Walker } from './footTraffic';
import { strollsOf } from './parkWalks';

const FRAME = 1 / 30;
const EVERYWHERE = { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000, zoom: 1 };
const SIZE = 16;

interface Town { streets: Pavements; plans: ParkPlans }

/** `#` a street, `P` a park, `H` homes, anything else open land. */
function town(rows: readonly string[]): Town {
  const at = (x: number, y: number) => rows[y]?.[x] ?? '.';
  const isRoad = (x: number, y: number) => at(x, y) === '#';
  const parks = rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === 'P' ? [{ id: y * row.length + x, x, y }] : [])));
  const plans = parkPlans(parks, () => 1, isRoad);
  return {
    plans,
    streets: {
      width: rows[0].length, height: rows.length, isRoad, isPaved: isRoad,
      appeal: (x, y) => ({ P: 0.7, H: 0.4 })[at(x, y)] ?? 0,
      parks: [...plans.values()].map((plan) => ({ ...turnedGround(NOT_TURNED, plan), x: plan.x, y: plan.y })),
    },
  };
}

/** Streets round some blocks and through them, and parks of all shapes between them. */
function randomTown(seed: number): Town {
  const random = createRng(seed);
  const whole = (n: number) => Math.floor(random() * n);
  const cells = Array.from({ length: SIZE }, () => Array<string>(SIZE).fill('.'));
  for (let i = 0; i < 7; i++) {
    const [x, y, w, h] = [whole(SIZE), whole(SIZE), 1 + whole(6), 1 + whole(6)];
    for (let v = y; v < Math.min(SIZE, y + h); v++) for (let u = x; u < Math.min(SIZE, x + w); u++) cells[v][u] = 'P';
  }
  for (let i = 0; i < 3; i++) {
    const at = whole(SIZE);
    for (let along = 0; along < SIZE; along++) if (i % 2) cells[along][at] = '#'; else cells[at][along] = '#';
  }
  return town(cells.map((row) => row.join('')));
}

function live({ streets }: Town, seconds: number, each: (people: readonly Walker[], traffic: FootTraffic) => void = () => {}, seed = 1, out = 1): FootTraffic {
  const people = new FootTraffic(seed);
  people.plan(streets);
  for (let t = 0; t < seconds; t += FRAME) {
    people.step(FRAME, EVERYWHERE, NOT_TURNED, out);
    each(people.walkers, people);
  }
  return people;
}
const isInPark = ({ piece }: Walker) => piece.stroll !== null && !piece.stroll.pavement;

function isWithin(points: readonly Point[], { x, y }: Point): boolean {
  let inside = false;
  points.forEach((p, i) => {
    const q = points[(i + points.length - 1) % points.length];
    if (p.y > y !== q.y > y && x < p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y)) inside = !inside;
  });
  return inside;
}

/** What is drawn on each tile of the parks as one turn of the view shows it, looked up by a point of the map. */
function drawnGround(plans: ParkPlans, turn: Turn) {
  const drawings = new Map<string, ReturnType<typeof drawCivicBuilding>>();
  const drawing = (plan: ParkPlan) => {
    const ground = turnedGround(turn, plan);
    const key = JSON.stringify(ground);
    if (!drawings.has(key)) drawings.set(key, drawCivicBuilding('park', 0, 'away', ground));
    return drawings.get(key)!;
  };
  return (x: number, y: number) => {
    const plan = plans.get(parkKey(Math.floor(x), Math.floor(y)));
    if (!plan) return null;
    const [corner, at] = [turn.tile(plan), turn.point({ x, y })];
    const { shapes } = drawing(plan);
    const on = (z: number) => fracToLocal(at.x - corner.x, at.y - corner.y, z);
    // A hedge along the edge is higher than what is right behind it.
    const isInside = [x % 1, y % 1].every((n) => n > 0.1 && n < 0.9);
    const lying = shapes.filter(({ foot, snow, line, color }) => !foot && snow === undefined && line === undefined && !(isInside && color === LEAF.light));
    const colors = lying.filter(({ points }) => isWithin(points, on(0))).map(({ color }) => color);
    return { ground: colors[colors.length - 1], standing: shapes.filter(({ foot }) => foot), on: on(0) };
  };
}
/** The slabs of a plaza have two colours, and a path crosses the rim of a paving to get there. */
const PAVINGS: readonly number[] = [TERRACE.base, PAVEMENT.base, PARK_COLORS.tile, PAVEMENT.joint, TERRACE.joint];

describe('strollsOf', () => {
  it('lies on the paths as they are drawn, from all four sides, and clear of all that stands in the parks', () => {
    const wrong: string[] = [];
    const looks = new Set<string>();
    let points = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const { plans, streets } = randomTown(seed);
      const grounds = ([0, 1, 2, 3] as Direction[]).map((direction) => drawnGround(plans, new Turn(direction, SIZE, SIZE)));
      const objects = [...plans.values()].flatMap((plan) => parkObjectsForCell(1, plan).map(({ kind, dx, dy }) => ({ kind, x: plan.x + (dx / 32 + dy / 16 + 1) / 2, y: plan.y + (dy / 16 + 1 - dx / 32) / 2 })));
      const people = new FootTraffic(seed);
      people.plan(streets);
      for (const piece of people.ways()) {
        if (!piece.stroll || piece.stroll.pavement) continue;
        looks.add(plans.get(parkKey(piece.x, piece.y))!.look);
        for (let i = 0; i <= 24; i++) for (const lane of [0, 0.5, 1]) {
          // Not just on a line between two tiles.
          const at = pointOn(piece.path, Math.min(piece.path.length - 1e-3, Math.max(1e-3, (piece.path.length * i) / 24)), lane);
          const [x, y] = [piece.x + at.x + 1e-4, piece.y + at.y + 1e-4];
          points++;
          const near = objects.find((object) => Math.hypot(object.x - x, object.y - y) < (['bench', 'lamp'].includes(object.kind) ? 0.08 : 0.06));
          if (near) wrong.push(`${seed}: ${near.kind} at ${x},${y}`);
          for (const [direction, groundAt] of grounds.entries()) {
            const drawn = groundAt(x, y);
            if (!drawn) continue;
            const { look } = plans.get(parkKey(Math.floor(x), Math.floor(y)))!;
            if (look === 'walk' ? drawn.ground !== TERRACE.base : !PAVINGS.includes(drawn.ground)) wrong.push(`${seed}/${direction}: ${look} ${drawn.ground?.toString(16)} at ${x},${y}`);
            for (const foot of new Set(drawn.standing.map((shape) => shape.foot!))) {
              // Its front edge is on the ground, half as far down on the screen as it is wide.
              const reach = Math.max(...drawn.standing.filter((shape) => shape.foot === foot).flatMap((shape) => shape.points.map((p) => p.y))) - foot.y;
              if (Math.hypot((drawn.on.x - foot.x) / 2, drawn.on.y - foot.y) < reach) wrong.push(`${seed}/${direction}: through what stands at ${x},${y}`);
            }
          }
        }
      }
    }
    expect(points).toBeGreaterThan(20_000);
    expect([...new Set(wrong)].slice(0, 20)).toEqual([]);
    for (const look of ['walk', 'roses', 'plaza', 'bandstand', 'garden', 'fair', 'meadow', 'lake']) expect([...looks]).toContain(look);
  });

  it('has no way on a tile of lawn, on a park of one tile and into water or a game', () => {
    expect(strollsOf(town(['.....', '.P.P.', '#####']).streets.parks!)).toEqual([]);
    const { plans, streets } = town(['PPPPPPPP', 'PPPPPPPP', 'PPPPPPPP', 'PPPPPPPP', 'PPPPPPPP', '########']);
    const closed = ['lawn', 'lake', 'pitch', 'pond', 'playground', 'court', 'grove', 'maze'];
    for (const { x, y, line, ends, size } of strollsOf(streets.parks!)) {
      expect(new Set(ends).size === 1 ? line.length : 2).toBeGreaterThan(1);
      for (const [u, v] of line.slice(1, -1)) if (size === 1) expect(closed).not.toContain(plans.get(parkKey(Math.floor(x + u), Math.floor(y + v)))!.look);
    }
  });
});

describe('FootTraffic in parks', () => {
  const PARK = ['HHHHHHHHHH', '##########', 'PPPPPPPPPP', 'PPPPPPPPPP', 'PPPPPPPPPP', 'PPPPPPPPPP', 'PPPPPPPPPP', '##########', 'HHHHHHHHHH'];

  it('comes in from the pavement, takes any way at a fork and goes out again, without a jump', () => {
    const last = new Map<Walker, { x: number; y: number; inPark: boolean; key: string; rest: number }>();
    const nextOf = new Map<string, Set<string>>();
    let [came, went, rested, led] = [0, 0, 0, 0];
    // Not an `expect` for each of half a million places, which takes most of a minute.
    const wrong = new Set<string>();
    live(town(PARK), 900, (people) => {
      for (const walker of people) {
        const before = last.get(walker);
        const now = { ...walker.at, inPark: isInPark(walker), key: walker.piece.key, rest: walker.rest };
        last.set(walker, now);
        if (!before) continue;
        const moved = Math.hypot(now.x - before.x, now.y - before.y);
        if (moved >= 0.3 * FRAME * 1.4 + 1e-6) wrong.add(`jumps ${moved} at ${now.x},${now.y}`);
        if (now.inPark && !before.inPark) came++;
        if (!now.inPark && before.inPark) went++;
        // Nor does a child or a dog cut through the fountain or the bed that they go round.
        const sight = walker.piece.stroll?.sight;
        if (sight) { led++; if (Math.hypot(walker.ledAt.x - sight.x, walker.ledAt.y - sight.y) < sight.near - 1e-6) wrong.add(`led through ${now.key}`); }
        if (before.rest > 0) { rested++; if (moved > 0) wrong.add(`moves while it rests at ${now.x},${now.y}`); }
        if (now.inPark && now.key !== before.key) nextOf.set(before.key, (nextOf.get(before.key) ?? new Set()).add(now.key));
      }
    });
    expect(came).toBeGreaterThan(20);
    expect(went).toBeGreaterThan(20);
    expect(Math.min(rested, led)).toBeGreaterThan(100);
    expect([...wrong]).toEqual([]);
    expect([...nextOf.values()].filter((ways) => ways.size > 1).length).toBeGreaterThan(5);
  });

  it('has nobody in a park without a gate to a street', () => {
    const rows = ['HHHHHHHHH', '#########', '.........', '.PPPPPPP.', '.PPPPPPP.', '.PPPPPPP.', '.PPPPPPP.'];
    const fenced = town(rows);
    expect(strollsOf(fenced.streets.parks!).length).toBeGreaterThan(5);
    expect([...new Set(live(fenced, 60).walkers.map(isInPark))]).toEqual([false]);
    // A street beside it opens one.
    expect(live(town([...rows.slice(0, 1), '.........', ...rows.slice(1, 2), ...rows.slice(3)]), 60).walkers.some(isInPark)).toBe(true);
  });

  it('is calmer than a street of shops, quieter at night, and inside the limit of people', () => {
    const count = (out: number) => {
      let [inPark, frames] = [0, 0];
      live(town(PARK), 120, (people) => { inPark += people.filter(isInPark).length; frames++; }, 3, out);
      return inPark / frames;
    };
    const day = count(1);
    // Fifty tiles of park; fifty of a street between shops have more than a hundred.
    expect(day).toBeGreaterThan(5);
    expect(day).toBeLessThan(25);
    expect(count(0.2)).toBeLessThan(day / 2);
    const huge = town(Array.from({ length: 64 }, (_, y) => (y % 8 === 0 ? '#' : 'P').repeat(64)));
    expect(live(huge, 1).walkers.length).toBeLessThan(1500);
  });

  it('is busier with homes across the street than in the open', () => {
    const share = (rows: readonly string[]) => {
      const people = new FootTraffic();
      people.plan(town(rows).streets);
      return [...people.ways()].reduce((sum, { stroll, share }) => sum + (stroll ? share : 0), 0);
    };
    const [busy, lonely] = [share(PARK), share(PARK.map((row) => row.replaceAll('H', '.')))];
    expect(lonely).toBeGreaterThan(5);
    expect(busy).toBeGreaterThan(lonely * 1.2);
  });

  it('fades where it stands when its path or its gate is gone, and lets the others walk on', () => {
    const people = live(town(PARK), 60);
    const inPark = people.walkers.filter(isInPark);
    expect(inPark.length).toBeGreaterThan(4);
    // The same city once more.
    people.plan(town(PARK).streets);
    expect(people.walkers.some(({ leaving }) => leaving > 0 && leaving < 0.01)).toBe(false);
    // Without its streets nobody can get in or out.
    people.plan(town(PARK.map((row) => row.replaceAll('#', '.'))).streets);
    const [before] = inPark;
    const { x, y } = before.at;
    people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    expect(before.at).toEqual({ x, y });
    expect(walkerOpacity(before)).toBeLessThan(1);
    for (let t = 0; t < 1; t += FRAME) people.step(FRAME, EVERYWHERE, NOT_TURNED, 1);
    expect(people.walkers).toEqual([]);
  });

  it('neither comes nor goes through a shelter or a stair before a gate, and still walks inside', () => {
    const { plans, streets } = town(PARK);
    const gates = (hasStop: Pavements['hasStop']) => {
      const people = new FootTraffic();
      people.plan({ ...streets, hasStop });
      return new Set([...people.ways()].filter(({ stroll }) => stroll?.pavement).map(({ x, y }) => `${x},${y}`));
    };
    const all = [...gates(undefined)];
    expect(all.length).toBeGreaterThan(2);
    expect([...gates((x, y) => `${x},${y}` === all[0])]).toEqual(all.slice(1));
    const inPark = live({ plans, streets: { ...streets, hasStop: () => true } }, 60).walkers.filter(({ piece }) => piece.stroll);
    expect(inPark.length).toBeGreaterThan(4);
    expect(inPark.every(isInPark)).toBe(true);
  });

  it('comes past the trees and lamps that stand on the pavement before a gate', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { streets } = randomTown(seed);
      const people = new FootTraffic(seed);
      people.plan(streets);
      for (const { x, y, path, stroll } of people.ways()) {
        if (!stroll?.pavement) continue;
        const isRoad = (dx: number, dy: number) => streets.isRoad(x + dx, y + dy);
        const objects = pavementObjects(x, y, roadAutoTile(isRoad), { isRoad, canPlant: () => true, isShop: () => false, isBridge: false });
        for (let i = 0; i <= 10; i++) for (const lane of [0, 1]) {
          const at = pointOn(path, (path.length * i) / 10, lane);
          for (const { u, v } of objects) expect(Math.hypot(at.x - u, at.y - v)).toBeGreaterThan(0.05);
        }
      }
    }
  });
});

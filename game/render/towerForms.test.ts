import { Container, type GraphicsContext } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { Building, BuildingType } from '../core/Building';
import { doorOf, tileTypeFromBuildingType } from '../core/Building';
import type { Frontage, Rect } from '../core/buildingFootprint';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { createRng } from '../core/prng';
import { createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { DepthOrder } from './depthOrder';
import { Construction } from './life/construction';
import { UtilityStatusOverlay } from './overlays/UtilityStatusOverlay';
import { TileRenderer, buildPixiAppRegistry } from './TileRenderer';
import { towerForms } from './towerForms';
import { Turn, type Direction } from './turn';
import { FORMS, formAt, GARDEN_TOWER, LARGE_FORMS, quarterAt, SIGNATURE, TWINS, zoneLookOf } from './visuals/polygon/zoneBuildings';
import { trailsOf } from './WaterLight';

// Without a browser there are no pictures.
vi.mock('./visuals/polygon/faceTexture', async (original) => ({
  ...(await original<typeof import('./visuals/polygon/faceTexture')>()),
  drawYardProp: (gfx: GraphicsContext) => gfx,
}));
vi.mock('./visuals/polygon/zoneBuildings', async (original) => {
  const real = await original<typeof import('./visuals/polygon/zoneBuildings')>();
  return { ...real, zoneLookOf: vi.fn(real.zoneLookOf) };
});

const SIZE = 48;
const FRONTS: Frontage[] = ['N', 'S', 'E', 'W'];
const cellsOf = ({ x, y, w, h }: Rect) => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));

function add(world: World, type: BuildingType, rect: Rect, more: Partial<Building> = {}): Building | null {
  const tower = world.getMap().getBuildings().addBuilding({
    type, footprint: cellsOf(rect), anchor: { x: rect.x, y: rect.y }, level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', structureRect: rect, ...more,
  });
  if (tower) for (const { x, y } of cellsOf(rect)) world.getMap().setTile(x, y, createTile(x, y, tileTypeFromBuildingType(type), 5));
  return tower;
}

/** Adds towers of all sizes one after the other wherever there is room, and calls `each` after every one. */
function build(world: World, count: number, seed: number, each: (tower: Building) => void = () => {}, area = SIZE): void {
  const random = createRng(seed);
  const pick = (n: number) => Math.floor(random() * n);
  for (let built = 0; built < count;) {
    const [w, h] = [[2, 1], [1, 3], [2, 2], [3, 2], [2, 3], [3, 3]][pick(6)];
    const tower = add(world, pick(3) ? 'commercial' : 'residential', { x: pick(area - 3), y: pick(area - 3), w, h }, { frontage: w === 1 ? 'E' : h === 1 ? 'S' : FRONTS[pick(4)] });
    if (tower === null) continue;
    built++;
    each(tower);
    for (const one of world.getMap().getBuildings().iterBuildings()) one.age++;
  }
}

const middle = ({ structureRect: { x, y, w, h } }: Building) => ({ x: x + w / 2, y: y + h / 2 });
const apart = (a: Building, b: Building) => Math.hypot(middle(a).x - middle(b).x, middle(a).y - middle(b).y);

function isAlike(a: Building, b: Building, forms: ReadonlyMap<number, number>): boolean {
  const quarter = (one: Building) => quarterAt(doorOf(one).x, doorOf(one).y);
  return a.type === b.type && forms.get(a.id) === forms.get(b.id) && (a.type !== 'commercial' || forms.get(a.id) !== SIGNATURE || quarter(a) === quarter(b));
}

describe('towerForms', () => {
  it('gives a new tower another form than the nearest one of its use has, and changes none that stands', () => {
    for (const seed of [1, 2, 3]) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      const standing: Building[] = [];
      let before: ReadonlyMap<number, number> = new Map();
      build(world, 90, seed, (tower) => {
        const forms = towerForms(world);
        for (const [id, form] of before) expect(forms.get(id)).toBe(form);
        const others = standing.filter(({ type }) => type === tower.type).sort((a, b) => apart(a, tower) - apart(b, tower));
        if (others.length > 0) {
          const nearest = others.filter((one) => apart(one, tower) === apart(others[0], tower));
          expect(nearest.some((one) => !isAlike(one, tower, forms))).toBe(true);
        }
        standing.push(tower);
        before = forms;
      });
      expect(before.size).toBe(90);
    }
  });

  it('keeps equal towers farther apart than their places alone would', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 90, 4);
    const all = [...world.getMap().getBuildings().iterBuildings()];
    const pairs = (forms: ReadonlyMap<number, number>, within: number) =>
      all.flatMap((a, i) => all.slice(i + 1).filter((b) => apart(a, b) <= within && isAlike(a, b, forms))).length;
    const byPlace = new Map(all.map((one) => [one.id, formAt(doorOf(one).x, doorOf(one).y)]));
    expect(pairs(towerForms(world), 5)).toBeLessThan(pairs(byPlace, 5) / 10);
  });

  it('leaves the form of its place to a tower that stands alone', () => {
    for (let x = 0; x < 20; x++) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      const tower = add(world, 'commercial', { x, y: 7, w: 2, h: 2 })!;
      expect(towerForms(world)).toEqual(new Map([[tower.id, formAt(x, 8)]]));
    }
  });

  it('lets the signature towers of two quarters stand side by side, because they are two forms', () => {
    let [alike, different] = [0, 0];
    for (const seed of [9, 10, 11, 12]) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      build(world, 90, seed);
      const forms = towerForms(world);
      const signatures = [...world.getMap().getBuildings().iterBuildings()].filter(({ id, type }) => type === 'commercial' && forms.get(id) === SIGNATURE);
      for (const [i, a] of signatures.entries()) for (const b of signatures.slice(i + 1)) if (apart(a, b) < 5) {
        if (isAlike(a, b, forms)) alike++;
        else different++;
      }
    }
    expect(alike).toBe(0);
    expect(different).toBeGreaterThan(3);
  });

  it('is the same after loading, also for an old house that became a tower after others', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    const house = add(world, 'commercial', { x: 40, y: 40, w: 2, h: 2 }, { density: 1 })!;
    build(world, 60, 5, () => towerForms(world), 40);
    expect(towerForms(world).has(house.id)).toBe(false);
    Object.assign(house, { density: 2, age: 0 });
    const forms = towerForms(world);
    expect(forms.has(house.id)).toBe(true);
    const loaded = new World(SIZE, SIZE, { regenerate: false });
    expect(deserializeWorldInto(loaded, serializeWorld(world))).toBe(true);
    expect(new Map([...towerForms(loaded)].sort())).toEqual(new Map([...forms].sort()));
  });

  it('is another one after loading for few of the large ones only, when one of them is gone', () => {
    let changed = 0;
    let all = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const world = new World(SIZE, SIZE, { regenerate: false });
      const random = createRng(seed);
      for (let count = 0; count < 24;) {
        if (add(world, 'commercial', { x: Math.floor(random() * 45), y: Math.floor(random() * 45), w: 3, h: 3 }) === null) continue;
        count++;
        towerForms(world);
        for (const one of world.getMap().getBuildings().iterBuildings()) one.age++;
      }
      world.getMap().getBuildings().removeBuilding([...world.getMap().getBuildings().iterBuildings()][3].id);
      const loaded = new World(SIZE, SIZE, { regenerate: false });
      deserializeWorldInto(loaded, serializeWorld(world));
      const again = towerForms(loaded);
      for (const [id, form] of towerForms(world)) {
        all++;
        if (again.get(id) !== form) changed++;
      }
    }
    expect(all).toBe(20 * 23);
    expect(changed / all).toBeLessThan(0.05);
  });

  it('stays when neighbours go, and is chosen anew when the tower itself grows', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 60, 6, () => towerForms(world));
    const forms = towerForms(world);
    const [first, ...rest] = [...world.getMap().getBuildings().iterBuildings()];
    for (const { id } of rest.filter((_, i) => i % 2 === 0)) world.getMap().getBuildings().removeBuilding(id);
    const after = towerForms(world);
    expect(after.size).toBe(30);
    for (const [id, form] of after) expect(form).toBe(forms.get(id));
    for (const { id } of rest) world.getMap().getBuildings().removeBuilding(id);
    first.structureRect = { ...first.structureRect };
    const door = doorOf(first);
    expect(towerForms(world)).toEqual(new Map([[first.id, formAt(door.x, door.y)]]));
  });

  it('is what all that draw a building get, from every side', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 60, 7, () => {}, 20);
    // The others have a badge on their roof.
    world.getPowerMap().isPowered = (x) => x >= 10;
    for (const { x, y } of cellsOf({ x: 21, y: 0, w: 8, h: 30 })) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    const forms = towerForms(world);
    const all = [...world.getMap().getBuildings().iterBuildings()];
    expect(all.filter((one) => forms.get(one.id) !== formAt(doorOf(one).x, doorOf(one).y)).length).toBeGreaterThan(10);
    for (const direction of [0, 1, 2, 3] as Direction[]) {
      const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
      const registry = buildPixiAppRegistry();
      const asked = new Map<string, number>();
      const ask = (name: string, run: () => void) => {
        vi.mocked(zoneLookOf).mockClear();
        run();
        for (const [i, [{ id }]] of vi.mocked(zoneLookOf).mock.calls.entries()) {
          const { value } = vi.mocked(zoneLookOf).mock.results[i];
          expect((value as ReturnType<typeof zoneLookOf>).form, `${name} ${id}`).toBe(forms.get(id));
        }
        asked.set(name, vi.mocked(zoneLookOf).mock.calls.length);
      };
      ask('buildings and yards', () => new TileRenderer(new Container(), new Container(), registry).render(city));
      ask('light on the water', () => trailsOf(city));
      ask('badges', () => {
        const depth = new DepthOrder();
        depth.update(city);
        new UtilityStatusOverlay(new Container(), new Container(), registry, { drawn: () => null }, { horizonOf: () => null }).render(city, depth, undefined, new Construction());
      });
      expect(Math.min(...asked.values()), [...asked].join()).toBeGreaterThan(5);
    }
  });

  it('has every form among the homes of a city, and no two alike within 10 tiles among a dozen skyscrapers on 3 by 3', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    for (let i = 0; i < LARGE_FORMS; i++) add(world, 'commercial', { x: 1 + 5 * (i % 4), y: 1 + 5 * Math.floor(i / 4), w: 3, h: 3 });
    for (let i = 0; i < 4 * FORMS; i++) add(world, 'residential', { x: 30 + 3 * (i % 5), y: 1 + 3 * Math.floor(i / 5), w: 2, h: 2 });
    const forms = towerForms(world);
    const homes = [...world.getMap().getBuildings().iterBuildings()].filter(({ type }) => type === 'residential');
    const offices = [...world.getMap().getBuildings().iterBuildings()].filter(({ type }) => type === 'commercial');
    expect(new Set(homes.map(({ id }) => forms.get(id))).size).toBe(FORMS);
    expect(offices.filter((a) => offices.some((b) => a !== b && apart(a, b) < 10 && isAlike(a, b, forms)))).toEqual([]);
    expect(offices.filter(({ id }) => forms.get(id)! >= FORMS).length).toBeGreaterThan(5);
  });

  it('is the twins for the first giant, the garden tower for the second, and then the one farther away', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 30, 13, () => towerForms(world), 20);
    // Along a street of its own, and round a corner.
    for (const [x, w, h, form] of [[1, 3, 4, TWINS], [40, 4, 3, GARDEN_TOWER], [30, 3, 4, TWINS], [12, 4, 3, GARDEN_TOWER]] as const) {
      const giant = add(world, 'commercial', { x, y: 40, w, h })!;
      expect(towerForms(world).get(giant.id)).toBe(form);
    }
  });

  it('is one for smaller land on smaller land', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 90, 14);
    const forms = towerForms(world);
    for (const { id, type, structureRect: { w, h } } of world.getMap().getBuildings().iterBuildings()) {
      expect(forms.get(id)).toBeLessThan(type === 'commercial' && w * h === 9 ? LARGE_FORMS : FORMS);
    }
  });
});

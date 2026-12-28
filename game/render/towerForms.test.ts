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
import { FORMS, formAt, quarterAt, SIGNATURE, zoneLookOf } from './visuals/polygon/zoneBuildings';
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
        new UtilityStatusOverlay(new Container(), new Container(), registry, { drawn: () => null }).render(city, depth, undefined, new Construction());
      });
      expect(Math.min(...asked.values()), [...asked].join()).toBeGreaterThan(5);
    }
  });

  it('has every form among the towers of a city', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    build(world, 40, 8);
    expect(new Set(towerForms(world).values()).size).toBe(FORMS);
  });
});

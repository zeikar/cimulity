import { describe, expect, it, vi } from 'vitest';
import { Container, GraphicsContext, type Graphics } from 'pixi.js';
import { DEFAULT_TICK_MS } from '../../core/GameLoop';
import { World, ZONE_GROWTH_INTERVAL } from '../../core/World';
import type { Building } from '../../core/Building';
import type { Rect } from '../../core/buildingFootprint';
import { silhouetteOf, type PickTarget } from '../buildingPick';
import { DepthOrder } from '../depthOrder';
import { StructureRenderer } from '../StructureRenderer';
import { TileRenderer } from '../TileRenderer';
import type { VisibleTileBounds } from '../viewportCulling';
import { SHADOW_Z } from '../visuals/polygon/paintKit';
import { silhouetteTopPx } from '../visuals/polygon/zoneBuildings';
import { MAX_BUILDING_LIFT_PX } from '../viewportCulling';
import { Construction, buildSeconds, dustPuffs, dustZIndices, groundMiddle, lookAt, type Dust, type Site } from './construction';
import { ScaffoldRenderer } from './ScaffoldRenderer';
import { SCAFFOLD_DOWN, SCAFFOLD_UP } from './scaffold';

const drawing = new GraphicsContext();
const site = (x: number, y: number, { w = 1, h = 1, top = 30 } = {}): Site => ({
  rect: { x, y, w, h }, at: { x: (x - y) * 32, y: (x + y) * 16 }, top, masses: [{ rect: { x0: 0.1, y0: 0.1, x1: w - 0.1, y1: h - 0.1 }, top }], drawing,
});
const running = () => {
  const construction = new Construction();
  construction.step(0, true);
  return construction;
};

describe('buildSeconds', () => {
  it('is 0.8 s for a small home and 2 s for the tallest tower', () => {
    expect(buildSeconds(silhouetteTopPx('residential', 1, 0))).toBeCloseTo(0.8);
    expect(buildSeconds(162)).toBeCloseTo(2);
    expect(buildSeconds(MAX_BUILDING_LIFT_PX)).toBeCloseTo(2);
    expect(buildSeconds(silhouetteTopPx('commercial', 5, 0))).toBeGreaterThan(1);
  });
});

describe('lookAt', () => {
  const heights = (work: Parameters<typeof lookAt>[1]) => Array.from({ length: 101 }, (_, i) => lookAt(i / 100, work).height);

  it('rises, never sinking, while the scaffolding stands, and is finished before it comes down', () => {
    for (const before of [[], [site(1, 1, { top: 18 })]]) {
      const work = { site: site(1, 1), before };
      const all = heights(work);
      expect(all).toEqual([...all].sort((a, b) => a - b));
      expect(new Set(all.slice(0, SCAFFOLD_UP * 100)).size).toBe(1);
      expect(lookAt(SCAFFOLD_DOWN, work)).toEqual({ height: 1, opacity: 1 });
    }
  });

  it('begins at the height of what stood there, the tallest of them, but no higher than it will be', () => {
    expect(heights({ site: site(1, 1), before: [site(1, 1, { top: 12 }), site(1, 1, { top: 24 })] })[0]).toBeCloseTo(0.8);
    expect(heights({ site: site(1, 1), before: [site(1, 1, { top: 50 })] })[0]).toBe(1);
  });

  it('is not seen until the scaffolding is up', () => {
    const [fresh, grown] = [{ site: site(1, 1), before: [] }, { site: site(1, 1), before: [site(1, 1)] }];
    expect([lookAt(SCAFFOLD_UP - 0.01, fresh).opacity, lookAt(SCAFFOLD_UP - 0.01, grown).opacity]).toEqual([0, 0]);
    expect(lookAt(SCAFFOLD_UP + 0.01, grown).opacity).toBe(1);
  });
});

describe('Construction', () => {
  /** When each site, in the order given, has started and finished to rise, in steps of 10 ms. */
  function film(sites: Site[], before: Site[] = []) {
    const construction = running();
    const resizes = sites.map(() => vi.fn());
    construction.build(sites.map((s, i) => ({ site: s, before, resize: resizes[i] })));
    const starting = resizes.map((resize) => resize.mock.lastCall![0]);
    const [from, to] = [sites.map(() => 0), sites.map(() => 0)];
    let done = 0;
    for (let i = 1; construction.isActive(); i++) {
      construction.step(0.01, true);
      if (done === 0 && [...construction.underWay()].every((work) => construction.progress(work) >= 1)) done = i / 100;
      resizes.forEach((resize, j) => {
        if (from[j] === 0 && resize.mock.lastCall![0] !== starting[j]) from[j] = i / 100;
        if (resize.mock.lastCall![0] !== 1) to[j] = i / 100;
      });
    }
    return { from, to, starting, done, last: resizes.map((resize) => resize.mock.lastCall) };
  }

  it('fills a row like a wave, whatever the order it is told of', () => {
    const { from, last, starting } = film([site(6, 3), site(4, 3), site(5, 3)]);
    expect(starting).toEqual([0, 0, 0]);
    expect(from[1]).toBeLessThan(from[2]);
    expect(from[2]).toBeLessThan(from[0]);
    expect(last).toEqual([[1, 1], [1, 1], [1, 1]]);
  });


  it('is over before the next growth pass at three times the speed, also when a whole quarter of the tallest grows', () => {
    const nextPass = (ZONE_GROWTH_INTERVAL * DEFAULT_TICK_MS) / 1000 / 3;
    expect(film(Array.from({ length: 200 }, (_, i) => site(i % 20, Math.floor(i / 20), { top: 200 }))).done).toBeLessThan(nextPass - 0.1);
  });

  it('keeps what is finished until all of it is, or until more is built', () => {
    const construction = running();
    const add = (x: number, top: number) => construction.build([{ site: site(x, 1, { top }), before: [], resize: vi.fn() }]);
    const left = () => [...construction.underWay()].map(({ site: { rect } }) => rect.x);
    add(1, 19);
    add(2, 162);
    construction.step(2, true);
    expect(left()).toEqual([1, 2]);
    add(3, 19);
    expect(left()).toEqual([2, 3]);
    construction.step(3, true);
    expect(left()).toEqual([]);
    expect(construction.isActive()).toBe(false);
  });

  it('does nothing while it is not shown, and ends at once when it no longer is', () => {
    const hidden = new Construction();
    const resize = vi.fn();
    hidden.build([{ site: site(1, 1), before: [], resize }]);
    hidden.demolish(site(2, 2));
    expect(resize).not.toHaveBeenCalled();
    expect(hidden.isActive()).toBe(false);

    const construction = running();
    construction.build([{ site: site(1, 1), before: [], resize }]);
    construction.demolish(site(2, 2));
    construction.step(0.01, false);
    expect(resize).toHaveBeenLastCalledWith(1, 1);
    expect(construction.isActive()).toBe(false);
  });

  it('leaves a drawing alone that is gone', () => {
    const construction = running();
    const resize = vi.fn();
    construction.build([{ site: site(1, 1), before: [], resize }]);
    construction.forget(resize);
    resize.mockClear();
    construction.step(0.1, true);
    expect(resize).not.toHaveBeenCalled();
  });

  it('raises no dust for a building that is gone before its turn, but keeps what is in the air', () => {
    const construction = running();
    const row = [1, 2, 3].map((x) => ({ site: site(x, 1), before: [], resize: vi.fn() }));
    construction.build(row);
    construction.step(0.06, true);
    construction.forget(row[1].resize);
    construction.forget(row[2].resize);
    expect(construction.clouds().map(({ site: { rect } }) => rect.x)).toEqual([1, 2]);
  });

  it('keeps a roof free until it is finished; what lay on the old one goes without a jump', () => {
    const construction = running();
    construction.build([{ site: site(1, 1), before: [], resize: vi.fn() }]);
    construction.build([{ site: site(5, 5), before: [site(5, 5, { top: 20 })], resize: vi.fn() }]);
    const inUse = () => [1, 5, 9].map((at) => construction.inUse({ x: at, y: at }));
    expect(inUse()).toEqual([0, 1, 1]);
    construction.step(0.05, true);
    expect(inUse()[1]).toBeGreaterThan(0.5);
    construction.step(buildSeconds(30) - 0.06, true);
    expect(inUse()).toEqual([0, 0, 1]);
    construction.step(0.1, true);
    expect(Math.min(...inUse())).toBeGreaterThan(0);
    construction.step(2, true);
    expect(inUse()).toEqual([1, 1, 1]);
  });
});

describe('dustPuffs', () => {
  const extent = (kind: Dust['kind'], age: number, at = site(3, 3, { w: 2, h: 2, top: 90 })) => {
    const puffs = dustPuffs({ site: at, kind, start: 0 }, age);
    return { puffs, area: puffs.reduce((sum, { radius, opacity }) => sum + radius ** 2 * opacity, 0) };
  };

  it('is thick at once where a building is gone, and drives out from under one that rises', () => {
    expect(extent('demolished', 0).area).toBeGreaterThan(0.5 * extent('demolished', 0.1).area);
    expect(extent('built', 0).area).toBeLessThan(0.4 * extent('built', 0.2).area);
  });

  it.each(['built', 'demolished'] as const)('has settled within a second, without a jump (%s)', (kind) => {
    const end = Array.from({ length: 100 }, (_, i) => i / 100).find((age) => extent(kind, age).puffs.length === 0)!;
    expect(end).toBeLessThan(0.9);
    expect(extent(kind, end - 0.02).area).toBeLessThan(0.15 * extent(kind, 0.2).area);
    expect(extent(kind, -0.1).puffs).toEqual([]);
  });

  it('stays round its building', () => {
    const at = site(3, 3, { w: 2, h: 2, top: 90 });
    const middle = groundMiddle(at.rect);
    for (const { x, y } of extent('demolished', 0.5, at).puffs) {
      expect(Math.abs(x - at.at.x - middle.x)).toBeLessThan(80);
      expect(y - at.at.y - middle.y).toBeGreaterThan(-90);
      expect(y - at.at.y - middle.y).toBeLessThan(45);
    }
  });
});

describe('dustZIndices', () => {
  const depth = new DepthOrder();
  depth.update(new World(12, 12, { regenerate: false }));
  const cloud = (x: number, y: number): Dust => ({ site: site(x, y), kind: 'demolished', start: 0 });
  const house = (x: number, y: number): PickTarget => ({
    silhouette: silhouetteOf([{ points: [{ x: -30, y: -20 }, { x: 30, y: -20 }, { x: 30, y: 30 }, { x: -30, y: 30 }] }]),
    at: { x: (x - y) * 32, y: (x + y) * 16 }, z: depth.zIndexAt(x, y), tile: { x, y },
  });
  const [back, front] = [cloud(4, 4), cloud(6, 6)];

  it('share one where nothing stands between', () => {
    const z = dustZIndices([back, front], depth, [house(9, 0)]);
    expect(z.get(front)).toBe(depth.zIndexAt(6, 6) + 0.5);
    expect(z.get(back)).toBe(z.get(front));
  });

  it('stay behind a building that covers one of them', () => {
    const z = dustZIndices([back, front], depth, [house(5, 5)]);
    expect(z.get(back)).toBe(depth.zIndexAt(4, 4) + 0.5);
    expect(z.get(front)).toBe(depth.zIndexAt(6, 6) + 0.5);
  });
});

describe('what is seen being built', () => {
  const ALL: VisibleTileBounds = { terrain: { minX: 0, maxX: 12, minY: 0, maxY: 12 }, buildings: { minX: 0, maxX: 12, minY: 0, maxY: 12 } };
  const LEFT: VisibleTileBounds = { terrain: { ...ALL.terrain, maxX: 4 }, buildings: { ...ALL.buildings, maxX: 4 } };

  function scene() {
    const world = new World(12, 12, { regenerate: false });
    const built = new Container();
    const construction = running();
    const tiles = new TileRenderer(new Container(), built, undefined, construction);
    const structures = new StructureRenderer(built, construction);
    /** In a container of its own here, so that the others hold only buildings. */
    const scaffolding = new Container();
    const scaffolds = new ScaffoldRenderer(scaffolding);
    const map = world.getMap().getBuildings();
    return {
      construction, tiles, structures, map, world, built, scaffolding,
      add: (rect: Rect, changes: Partial<Building> = {}) => map.addBuilding({
        type: 'residential', level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', anchor: { x: rect.x, y: rect.y },
        footprint: Array.from({ length: rect.w * rect.h }, (_, i) => ({ x: rect.x + (i % rect.w), y: rect.y + Math.floor(i / rect.w) })),
        structureRect: rect, ...changes,
      })!,
      render(bounds = ALL) {
        tiles.render(world, bounds);
        structures.render(world, tiles.getDepthOrder(), bounds);
        scaffolds.render(construction, tiles.getDepthOrder());
      },
      /** Heights of the buildings as drawn, without their shadows. */
      heights: () => built.children.filter(({ zIndex }) => zIndex !== SHADOW_Z).map(({ scale }) => scale.y),
      kinds: () => construction.clouds().map(({ kind }) => kind),
    };
  }

  it('is a new building, but neither a loaded one nor one that comes into view', () => {
    const { add, tiles, render, heights, kinds } = scene();
    add({ x: 1, y: 1, w: 1, h: 1 });
    add({ x: 8, y: 1, w: 1, h: 1 });
    render(LEFT);
    render(ALL);
    render(LEFT);
    render(ALL);
    expect(heights()).toEqual([1, 1]);
    tiles.markBuildingsChanged([add({ x: 3, y: 1, w: 1, h: 1 }).id]);
    render();
    expect(heights()).toEqual([1, 1, 0]);
    expect(kinds()).toEqual(['built']);
  });

  it('is not one that grew out of view', () => {
    const { add, tiles, render, heights } = scene();
    render(LEFT);
    tiles.markBuildingsChanged([add({ x: 8, y: 1, w: 1, h: 1 }).id]);
    render(LEFT);
    render(ALL);
    expect(heights()).toEqual([1]);
  });

  it('shows also in a frame in which the view moves by a tile, but not on what only comes into view then', () => {
    const { add, map, tiles, render, heights, kinds } = scene();
    const old = add({ x: 1, y: 1, w: 1, h: 1 });
    const outside = add({ x: 8, y: 1, w: 1, h: 1 });
    render(LEFT);
    map.removeBuilding(old.id);
    outside.abandoned = true;
    tiles.markBuildingsChanged([old.id, outside.id, add({ x: 3, y: 1, w: 1, h: 1 }).id]);
    render(ALL);
    expect(heights()).toEqual([0, 1]);
    expect(kinds()).toEqual(['demolished', 'built']);
  });

  it.each<[string, Partial<Building>]>([
    ['a level more', { level: 4 }],
    ['more density', { density: 2 }],
    ['more ground', { structureRect: { x: 1, y: 1, w: 1, h: 2 } }],
  ])('is %s, but not an empty house', (_, growth) => {
    const { add, tiles, render, heights, construction } = scene();
    const house = add({ x: 1, y: 1, w: 1, h: 2 }, { level: 3, structureRect: { x: 1, y: 2, w: 1, h: 1 } });
    render();
    house.abandoned = true;
    tiles.markBuildingsChanged([house.id]);
    render();
    expect(heights()).toEqual([1]);
    expect(construction.isActive()).toBe(false);
    Object.assign(house, growth);
    tiles.markBuildingsChanged([house.id]);
    render();
    expect([...construction.underWay()]).toHaveLength(1);
    expect(heights()[0]).toBeGreaterThan(0.2);
    expect(heights()[0]).toBeLessThanOrEqual(1);
  });

  it('rises with its shadow, from the middle of its ground', () => {
    const { add, world, tiles, structures, render, built } = scene();
    render();
    const rect = { x: 1, y: 1, w: 2, h: 1 };
    tiles.markBuildingsChanged([add(rect).id]);
    const footprint = [0, 1].flatMap((y) => [0, 1].map((x) => ({ x: 6 + x, y: 6 + y })));
    world.getStructureMap().addStructure({ type: 'hospital', footprint, anchor: { x: 6, y: 6 } });
    structures.markTilesChanged(footprint);
    render();
    const drawn = built.children.map(({ origin, scale }) => ({ x: origin.x, y: origin.y, height: scale.y }));
    const [house, hospital] = [groundMiddle(rect), groundMiddle({ w: 2, h: 2 })].map((middle) => ({ ...middle, height: 0 }));
    expect(drawn).toEqual([house, house, hospital, hospital]);
  });

  it('is a merged building that rises from the height of the two, which leave no dust of their own', () => {
    const { add, map, tiles, render, heights, kinds } = scene();
    const [a, b] = [add({ x: 1, y: 1, w: 1, h: 1 }, { level: 3 }), add({ x: 2, y: 1, w: 1, h: 1 }, { level: 3 })];
    render();
    map.removeBuilding(a.id);
    map.removeBuilding(b.id);
    const merged = add({ x: 1, y: 1, w: 2, h: 1 }, { level: 3 });
    tiles.markBuildingsChanged([a.id, b.id, merged.id]);
    render();
    expect(heights()).toHaveLength(1);
    expect(heights()[0]).toBeGreaterThan(0.4);
    expect(kinds()).toEqual(['built']);
  });

  it('can be picked at its full size from the first frame', () => {
    const { add, tiles, render, world } = scene();
    const [loaded, grown] = [scene(), { add, tiles, render, world }];
    loaded.add({ x: 1, y: 1, w: 1, h: 1 });
    loaded.render();
    render();
    tiles.markBuildingsChanged([grown.add({ x: 1, y: 1, w: 1, h: 1 }).id]);
    render();
    const targets = ({ tiles: t, world: w }: Pick<typeof grown, 'tiles' | 'world'>) =>
      [...t.pickTargets(w)].map(({ silhouette, at }) => ({ silhouette, x: at.x, y: at.y }));
    expect(targets(grown)).toEqual(targets(loaded));
  });

  it('is a structure that a tool places or pulls down, but not one that is loaded or leaves the view', () => {
    const { world, structures, construction, render, heights, kinds } = scene();
    const add = (x: number) => world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x, y: 1 }], anchor: { x, y: 1 } })!;
    add(1);
    const second = add(8);
    render();
    render(LEFT);
    expect(kinds()).toEqual([]);
    render();
    expect(heights()).toEqual([1, 1]);
    add(5);
    structures.markTilesChanged([{ x: 5, y: 1 }]);
    render();
    expect(heights()).toEqual([1, 1, 0]);
    construction.step(2, true);
    construction.step(0, true);
    render(LEFT);
    render();
    expect(heights()).toEqual([1, 1, 1]);
    expect(kinds()).toEqual([]);
    world.getStructureMap().removeStructure(second.id);
    structures.markTilesChanged([{ x: 8, y: 1 }]);
    render();
    expect(kinds()).toEqual(['demolished']);
  });

  it('is dust where a building was pulled down, and nothing else is left of one that was being built', () => {
    const { add, map, tiles, render, construction, kinds, scaffolding } = scene();
    render();
    const house = add({ x: 1, y: 1, w: 1, h: 1 });
    tiles.markBuildingsChanged([house.id]);
    render();
    expect(scaffolding.children.length).toBeGreaterThan(0);
    map.removeBuilding(house.id);
    tiles.markBuildingsChanged([house.id]);
    render();
    expect(kinds()).toEqual(['built', 'demolished']);
    expect(scaffolding.children).toHaveLength(0);
    construction.step(0.1, true);
  });

  it('is scaffolding on both sides of the building, between its neighbours, and none once it is done', () => {
    const { add, tiles, render, construction, scaffolding } = scene();
    render();
    const house = add({ x: 3, y: 3, w: 2, h: 2 }, { level: 5 });
    tiles.markBuildingsChanged([house.id]);
    render();
    const seen = () => scaffolding.children.filter(({ alpha }) => alpha > 0).length;
    expect(seen()).toBe(0);
    const count = scaffolding.children.length;
    const z = tiles.getDepthOrder().zIndexAt(3, 3);
    const places = scaffolding.children.map(({ zIndex }) => zIndex - z);
    expect(places.filter((place) => place < 0)).toHaveLength(count / 2);
    expect(places.every((place) => Math.abs(place) < 0.5)).toBe(true);
    construction.step(buildSeconds(52) / 2, true);
    render();
    expect(seen()).toBe(count);
    construction.step(buildSeconds(52), true);
    render();
    expect(seen()).toBe(0);
    construction.step(1, true);
    render();
    expect(scaffolding.children).toHaveLength(0);
  });

  it('keeps showing what stood there until the scaffolding is up', () => {
    const { add, map, tiles, render, construction, scaffolding, built } = scene();
    const [a, b] = [add({ x: 1, y: 1, w: 1, h: 1 }, { level: 3 }), add({ x: 2, y: 1, w: 1, h: 1 }, { level: 3 })];
    render();
    const old = built.children.filter(({ zIndex }) => zIndex !== SHADOW_Z).map((body) => (body as Graphics).context);
    map.removeBuilding(a.id);
    map.removeBuilding(b.id);
    tiles.markBuildingsChanged([a.id, b.id, add({ x: 1, y: 1, w: 2, h: 1 }, { level: 3 }).id]);
    render();
    const olds = () => (scaffolding.children as Graphics[]).filter(({ context, alpha }) => alpha === 1 && old.includes(context)).length;
    const opacity = () => built.children.find(({ zIndex }) => zIndex !== SHADOW_Z)!.alpha;
    expect([olds(), opacity()]).toEqual([2, 0]);
    construction.step(0.6 * buildSeconds(35), true);
    render();
    expect([olds(), opacity()]).toEqual([0, 1]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { Container, Texture, type Renderer, type Sprite } from 'pixi.js';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { DecorationRenderer } from './DecorationRenderer';
import { DepthOrder } from './depthOrder';
import { ghostsOf } from './structureLook';
import { parkLookAt } from './visuals/polygon/parkPlan';
import { LitPictures } from './LitPictures';
import { screenToTileRaw, screenToTileWithTerrain, tileToScreenWithHeight } from './IsoTransform';
import { Turn, type Direction } from './turn';
import * as faceTexture from './visuals/polygon/faceTexture';

const SIZE = 24;

vi.mock('./visuals/polygon/faceTexture', () => {
  const textures = new Map<string, Texture>();
  const named = (label: string) => {
    if (!textures.has(label)) textures.set(label, new Texture({ label }));
    return textures.get(label)!;
  };
  return {
    getTreeTexture: (variant: number) => named(`tree-${variant}`), getGroundSprite: named, getBenchTexture: () => named('bench'),
    getGreyTexture: (texture: Texture) => texture, getGlowTexture: () => named('glow'), getGrassTexture: () => named('grass'), getParkTexture: () => named('park'),
    getDirtTexture: () => named('dirt'), getSandTexture: () => named('sand'), getYardTexture: named, getYardPropsTexture: () => named('yard-props'), SPRITE_OPTIONS: {},
  };
});

/** Streets round a park, shops, homes with gardens and an empty zone, with meadows and a lake outside. */
function town(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  const map = world.getMap();
  for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, x > 18 && x < 23 && y > 17 && y < 22 ? 0 : 1);
  for (let i = 0; i < SIZE; i++) for (const line of [4, 9, 14]) {
    map.setTile(i, line, createTile(i, line, TileType.ROAD));
    if (i < 15) map.setTile(line, i, createTile(line, i, TileType.ROAD));
  }
  for (let x = 5; x < 9; x++) {
    for (let y = 5; y < 9; y++) {
      map.setTile(x, y, createTile(x, y, TileType.PARK));
      world.getStructureMap().addStructure({ type: 'park', footprint: [{ x, y }], anchor: { x, y } });
    }
    const [home, shop] = [[1, 2, 3], [10, 11, 12, 13]].map((rows) => rows.map((y) => ({ x, y })));
    for (const [type, zone, footprint, front] of [['residential', TileType.ZONE_RESIDENTIAL, home, 3], ['commercial', TileType.ZONE_COMMERCIAL, shop, 13]] as const) {
      for (const { y } of footprint) map.setTile(x, y, createTile(x, y, zone));
      map.getBuildings().addBuilding({
        type, footprint, anchor: footprint[0], level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: front, w: 1, h: 1 },
      });
    }
  }
  for (let x = 15; x < 20; x++) map.setTile(x, 5, createTile(x, 5, TileType.ZONE_INDUSTRIAL));
  return world;
}

function drawn(world: World, direction: Direction, zoom = 1, grey = false) {
  const turn = new Turn(direction, SIZE, SIZE);
  const city = seenFrom(world, turn);
  const depth = new DepthOrder();
  depth.update(city);
  const container = new Container();
  const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
  const renderer = new DecorationRenderer(container);
  renderer.render(city, depth, { terrain: all, buildings: all }, grey, zoom);
  const lift = -tileToScreenWithHeight({ x: 0, y: 0 }, world.getTerrain().getRenderHeight(1, 1)).y;
  return (container.children as Sprite[]).map((sprite) => {
    const place = turn.corePoint(screenToTileRaw(sprite.x, sprite.y + lift));
    return { kind: sprite.texture.label!, x: place.x, y: place.y, sprite };
  });
}
const kinds = (objects: ReturnType<typeof drawn>) => new Set(objects.map(({ kind }) => kind));
const ON_SLOPES = new Set(['boulders', 'reeds']);

describe('DecorationRenderer', () => {
  it('has everything at the same place from every side', () => {
    const world = town();
    const places = ([0, 1, 2, 3] as const).map((direction) => drawn(world, direction)
      .map(({ kind, x, y }) => (ON_SLOPES.has(kind) ? kind : `${kind} ${(x + 1e-6).toFixed(3)} ${(y + 1e-6).toFixed(3)}`)).sort());
    const all = kinds(drawn(world, 0));
    for (const kind of ['tree-0', 'tree-1', 'tree-2', 'tree-street', 'planter', 'lamp', 'bench', 'boulders']) expect([kind, all.has(kind)]).toEqual([kind, true]);
    expect(places[0].length).toBeGreaterThan(80);
    for (const other of places.slice(1)) expect(other).toEqual(places[0]);
  });

  it('plants trees along a street only where the ground beside it is open', () => {
    const world = town();
    const map = world.getMap();
    const trees = drawn(world, 0).filter(({ kind }) => kind === 'tree-street');
    expect(trees.length).toBeGreaterThan(5);
    for (const { x, y } of trees) {
      const [tx, ty] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [x - tx - 0.5, y - ty - 0.5];
      const [bx, by] = [tx + (Math.abs(u) > 0.2 ? Math.sign(u) : 0), ty + (Math.abs(v) > 0.2 ? Math.sign(v) : 0)];
      const building = map.getBuildings().getBuildingAt(bx, by);
      const isYard = building !== null && building.structureRect.y !== by;
      expect([TileType.PARK, TileType.GRASS].includes(map.getTile(bx, by)!.type) || isYard).toBe(true);
    }
  });

  it('turns the bench with the map', () => {
    const world = town();
    const benches = (direction: Direction) => drawn(world, direction).filter(({ kind }) => kind === 'bench')
      .map(({ x, y, sprite }) => `${x.toFixed(2)} ${y.toFixed(2)} ${Math.sign(sprite.scale.x)}`).sort();
    expect(benches(2)).toEqual(benches(0));
    expect(benches(1)).toEqual(benches(0).map((bench) => (bench.endsWith('-1') ? bench.slice(0, -2) + '1' : bench.slice(0, -1) + '-1')).sort());
  });

  it('gives the preview of a park what will stand on it, from every side', () => {
    // A grove, which has the most on it.
    const at = [1, 2, 3].flatMap((x) => [5, 6, 7, 8].map((y) => ({ x, y }))).find(({ x, y }) => parkLookAt(x, y) === 'grove')!;
    for (const direction of [0, 1, 2, 3] as const) {
      const world = town();
      const turn = new Turn(direction, SIZE, SIZE);
      const describeAll = (sprites: Sprite[], from = { x: 0, y: 0 }) =>
        sprites.map(({ texture, x, y, scale }) => `${texture.label} ${(x - from.x).toFixed(3)} ${(y - from.y).toFixed(3)} ${scale.x} ${scale.y}`).sort();
      const [{ id, park }] = ghostsOf(seenFrom(world, turn), { type: 'park', anchors: [at], refused: false });
      const spritesIn = (color: number | null) => new DecorationRenderer(new Container()).parkSprites(id, park!, turn, color);
      const planned = describeAll(spritesIn(null));
      expect(planned.length).toBeGreaterThan(1);
      expect(spritesIn(0xff0000).map(({ tint }) => tint)).toEqual(planned.map(() => 0xff0000));
      world.getMap().setTile(at.x, at.y, createTile(at.x, at.y, TileType.PARK));
      expect(world.getStructureMap().addStructure({ type: 'park', footprint: [at], anchor: at })!.id).toBe(id);
      const corner = tileToScreenWithHeight(turn.tile(at), world.getTerrain().getRenderHeight(at.x, at.y));
      const all = describeAll(drawn(world, direction).map(({ sprite }) => sprite), corner);
      expect(all).toEqual(expect.arrayContaining(planned));
    }
  });

  it.each(['getBusStops', 'getEntrances'] as const)('leaves the pavements to what %s says stands there', (layer) => {
    const world = town();
    const onPavement = () => drawn(world, 0).filter(({ kind }) => ['lamp', 'planter', 'tree-street'].includes(kind)).map(({ kind, x, y }) => ({ kind, tile: `${Math.floor(x)},${Math.floor(y)}` }));
    const before = onPavement();
    const stop = before.find(({ kind }) => kind === 'tree-street')!.tile;
    const [x, y] = stop.split(',').map(Number);
    world[layer]().set(x, y, true);
    expect(onPavement()).toEqual(before.filter(({ tile }) => tile !== stop));
    world[layer]().set(x, y, false);
    expect(onPavement()).toEqual(before);
  });

  it('has no lamps on a small map, and nothing on pavements in a data view', () => {
    const world = town();
    expect(kinds(drawn(world, 0, 0.5)).has('lamp')).toBe(false);
    expect(kinds(drawn(world, 0, 0.5)).has('tree-street')).toBe(true);
    const grey = kinds(drawn(world, 0, 1, true));
    for (const kind of ['lamp', 'planter', 'tree-street']) expect(grey.has(kind)).toBe(false);
    expect(grey.has('bench')).toBe(true);
  });

  it('fades lamps and planters with the zoom', () => {
    const faded = drawn(town(), 0, 0.6).filter(({ sprite }) => sprite.alpha < 1);
    expect(kinds(faded)).toEqual(new Set(['lamp', 'planter']));
    for (const { sprite } of faded) expect(sprite.alpha).toBeCloseTo(0.4);
  });

  it('puts what stands on the far pavement behind the traffic of the street, and the rest in front of it', () => {
    const world = town();
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, SIZE, SIZE);
      const depth = new DepthOrder();
      depth.update(seenFrom(world, turn));
      const seen = { far: 0, near: 0 };
      for (const { kind, x, y, sprite } of drawn(world, direction)) {
        // Parks have lamps of their own, inside.
        if (!['lamp', 'planter', 'tree-street'].includes(kind) || world.getMap().getTile(Math.floor(x), Math.floor(y))?.type === TileType.PARK) continue;
        const [tile, point] = [turn.tile({ x: Math.floor(x), y: Math.floor(y) }), turn.point({ x, y })];
        const isFar = point.x - tile.x + point.y - tile.y < 0.98;
        seen[isFar ? 'far' : 'near']++;
        const layer = depth.layerAt(tile.x, tile.y);
        const street = depth.roadZIndex(layer);
        if (isFar) {
          expect(sprite.zIndex).toBeLessThan(street);
          if (layer > 0) expect(sprite.zIndex).toBeGreaterThan(depth.roadZIndex(layer - 1));
        } else expect(sprite.zIndex).toBeGreaterThan(street);
      }
      expect(Math.min(seen.far, seen.near)).toBeGreaterThan(5);
    }
  });

  it('has two glows at every lamp with power, which fade with it', () => {
    const world = town();
    const powered = vi.spyOn(world.getPowerMap(), 'isPowered').mockImplementation((x) => x < 10);
    const depth = new DepthOrder();
    depth.update(world);
    const container = new Container();
    const renderer = new DecorationRenderer(container);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    renderer.render(world, depth, { terrain: all, buildings: all }, false, 0.6);
    const of = (label: string) => (container.children as Sprite[]).filter(({ texture }) => texture.label === label);
    const [lamps, glows] = [of('lamp'), of('glow')];
    expect(glows.length).toBeGreaterThan(4);
    expect(glows.length).toBeLessThan(2 * lamps.length);
    expect(glows.length % 2).toBe(0);
    for (const { alpha } of glows) expect(alpha).toBeCloseTo(0.4);
    powered.mockRestore();
    renderer.destroy();
  });

  it('has lights on a fir beside a street with power, and none without power or in a data view', () => {
    const world = town();
    const map = world.getMap();
    // Another park, where no street is.
    const far = { x: 11, y: 11 };
    map.setTile(far.x, far.y, createTile(far.x, far.y, TileType.PARK));
    world.getStructureMap().addStructure({ type: 'park', footprint: [far], anchor: far });
    const isRoad = (x: number, y: number) => map.getTile(x, y)?.type === TileType.ROAD;
    const power = vi.spyOn(world.getPowerMap(), 'isPowered');
    const pictures = vi.spyOn(LitPictures.prototype, 'get').mockImplementation((label) => new Texture({ label }));
    const depth = new DepthOrder();
    depth.update(world);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    const count = (hasPower: boolean, grey: boolean) => {
      power.mockImplementation((x, y) => hasPower && isRoad(x, y));
      const container = new Container();
      const renderer = new DecorationRenderer(container, { render: () => {} } as unknown as Renderer);
      renderer.render(world, depth, { terrain: all, buildings: all }, grey);
      const counts = ['fir0', 'fir-lights', 'fir-glow'].map((label) => (container.children as Sprite[]).filter(({ texture }) => texture.label === label).length);
      renderer.destroy();
      return counts;
    };
    const [firs, lights, glows] = count(true, false);
    expect(lights).toBeGreaterThan(0);
    expect(glows).toBe(lights);
    // All of the large park, also those in its middle.
    expect(lights).toBe(firs - 1);
    expect(count(false, false)).toEqual([firs, 0, 0]);
    expect(count(true, true).slice(1)).toEqual([0, 0]);
    power.mockRestore();
    pictures.mockRestore();
  });

  it('has no tree of another colour in a grove or a row along a street, but some in parks', () => {
    const pictures = vi.spyOn(LitPictures.prototype, 'get').mockImplementation((label) => new Texture({ label }));
    const labels = (world: World, size: number) => {
      const depth = new DepthOrder();
      depth.update(world);
      const all = { minX: 0, maxX: size, minY: 0, maxY: size };
      const container = new Container();
      const renderer = new DecorationRenderer(container, { render: () => {} } as unknown as Renderer);
      renderer.render(world, depth, { terrain: all, buildings: all }, false);
      const found = new Set((container.children as Sprite[]).map(({ texture }) => texture.label!).filter((label) => /^tree[01]/.test(label)));
      renderer.destroy();
      return [...found].sort();
    };
    const land = new World(64, 64, { regenerate: false });
    for (let y = 0; y < 64; y += 8) for (let x = 0; x < 64; x++) land.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    // Group 2 is green in spring, and the low trees of group 3 are red in autumn.
    expect(labels(land, 64)).toEqual(['tree00', 'tree01', 'tree10', 'tree11', 'tree13']);
    expect(labels(town(), SIZE).some((label) => label.endsWith('2'))).toBe(true);
    pictures.mockRestore();
  });

  it('has willows beside a lake', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, y % 8 < 4 ? 1 : 0);
    const willows = drawn(world, 0).filter(({ kind }) => kind === 'tree-willow');
    expect(willows.length).toBeGreaterThan(3);
    for (const { y } of willows) expect([0, 2]).toContain(Math.floor(y) % 8);
  });

  it.each([1, 2, 3, 6])('has nothing in the water of lakes with banks %i steps high, from any side', (rise) => {
    // Lakes of two tiles at other places each time, because only some tiles have a tree or reeds.
    for (let place = 0; place < 9; place++) {
      const land = new World(SIZE, SIZE, { regenerate: false });
      const isLake = (x: number, y: number) => (x + place) % 5 < 3 && (y + Math.floor(place / 3)) % 6 < 3;
      for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) land.getTerrain().unsafeSetVertexHeight(x, y, isLake(x, y) ? 0 : rise);
      for (const direction of [0, 1, 2, 3] as const) {
        const terrain = seenFrom(land, new Turn(direction, SIZE, SIZE)).getTerrain();
        // A little lower, because one can stand right on the rim of a bank.
        const feet = drawn(land, direction).map(({ kind, sprite: { x, y } }) => ({ kind, on: screenToTileWithTerrain({ x, y: y + 3 }, terrain, SIZE, SIZE) }));
        expect(feet.length).toBeGreaterThan(20);
        const isWater = ({ x, y }: { x: number; y: number }) => Object.values(terrain.getTileCornerHeights(x, y)).every((height) => height === 0);
        expect(feet.filter(({ on }) => isWater(on)), `from ${direction}`).toEqual([]);
      }
    }
  });

  it('has rock on the flanks of land that is raised, and none of it where the land is low again or a road leads up', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    const flanks = () => drawn(world, 0).filter(({ kind }) => kind === 'outcrop' || kind === 'crag').map(({ sprite: { x, y } }) => `${x},${y}`);
    const raise = (top: number) => {
      for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) world.getTerrain().unsafeSetVertexHeight(x, y, Math.max(1, top - 2 * Math.abs(x - 12)));
    };
    raise(1);
    expect(flanks()).toEqual([]);
    raise(8);
    const wild = flanks();
    expect(wild.length).toBeGreaterThan(1);
    // A road on every other tile leaves none without one beside it.
    for (let y = 0; y < SIZE; y++) for (let x = 8 + (y % 2); x < 16; x += 2) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
    expect(flanks()).toEqual([]);
    for (let y = 0; y < SIZE; y++) for (let x = 8; x < 16; x++) world.getMap().setTile(x, y, createTile(x, y, TileType.GRASS));
    expect(flanks()).toEqual(wild);
    raise(1);
    expect(flanks()).toEqual([]);
  });

  it('stands on the ground of a steep slope at its own point, not as high as the highest corner', () => {
    const [level, ridges] = [0, 1].map((rough) => {
      const land = new World(SIZE, SIZE, { regenerate: false });
      for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) land.getTerrain().unsafeSetVertexHeight(x, y, 1 + rough * 2 * (x % 2));
      return land;
    });
    for (const direction of [0, 1, 2, 3] as const) {
      const turn = new Turn(direction, SIZE, SIZE);
      const sorted = <T extends { x: number; y: number }>(feet: T[]) => feet.sort((a, b) => a.x - b.x || a.y - b.y);
      const feet = sorted(drawn(ridges, direction).map(({ sprite: { x, y } }) => ({ x, y })));
      const ground = sorted(drawn(level, direction).map(({ x, y }) => tileToScreenWithHeight(turn.point({ x, y }), 1 + 2 * (1 - Math.abs(1 - (x % 2))))));
      expect(feet.length).toBeGreaterThan(20);
      expect(feet).toHaveLength(ground.length);
      feet.forEach(({ x, y }, i) => {
        expect(x).toBeCloseTo(ground[i].x);
        // A few lean a little over the edge of their tile, and stand as high as on it.
        expect(Math.abs(y - ground[i].y)).toBeLessThan(3.5);
      });
    }
  });

  it('shows a season also without a picture that did not load', () => {
    const missing = vi.spyOn(faceTexture, 'getGroundSprite').mockImplementation((name) => (name === 'bush' ? null : new Texture()));
    const renderer = new DecorationRenderer(new Container(), { render: () => {} } as unknown as Renderer);
    missing.mockRestore();
    // As if the season had a picture of it.
    for (const t of [0, 0.5]) expect(() => renderer.showSeason({ from: 'spring', to: 'summer', t })).not.toThrow();
    renderer.destroy();
  });

  it('places nothing again in the next frame for a picture that did not load', () => {
    const missing = vi.spyOn(faceTexture, 'getGroundSprite').mockImplementation((name) => (name === 'tree-2' ? null : new Texture()));
    const world = town();
    const depth = new DepthOrder();
    depth.update(world);
    const container = new Container();
    const renderer = new DecorationRenderer(container);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    renderer.render(world, depth, { terrain: all, buildings: all }, false);
    expect(missing).toHaveBeenCalledWith('tree-2');
    expect(container.children.length).toBeGreaterThan(80);
    missing.mockClear();
    renderer.render(world, depth, { terrain: all, buildings: all }, false);
    expect(missing).not.toHaveBeenCalled();
    missing.mockRestore();
    renderer.destroy();
  });

  it('does not fade a tree that takes the place of a lamp', () => {
    // A junction between four empty zones, of which the one with the lamp becomes a meadow.
    const world = new World(SIZE, SIZE, { regenerate: false });
    const map = world.getMap();
    for (let y = 5; y < 14; y++) for (let x = 5; x < 14; x++) map.setTile(x, y, createTile(x, y, x === 9 || y === 9 ? TileType.ROAD : TileType.ZONE_INDUSTRIAL));
    const container = new Container();
    const renderer = new DecorationRenderer(container);
    const depth = new DepthOrder();
    depth.update(world);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    const cornerOf = ({ x, y }: Sprite) => {
      const place = screenToTileRaw(x, y - tileToScreenWithHeight({ x: 0, y: 0 }, world.getTerrain().getRenderHeight(1, 1)).y);
      return { x: place.x > 9.5 ? 10 : 8, y: place.y > 9.5 ? 10 : 8, inside: Math.max(Math.abs(place.x - 9.5), Math.abs(place.y - 9.5)) < 0.5 };
    };
    renderer.render(world, depth, { terrain: all, buildings: all }, false, 0.6);
    const lamp = (container.children as Sprite[]).find((sprite) => cornerOf(sprite).inside)!;
    expect([lamp.texture.label, lamp.alpha.toFixed(1)]).toEqual(['lamp', '0.4']);
    const { x, y } = cornerOf(lamp);
    map.setTile(x, y, createTile(x, y, TileType.GRASS));
    depth.update(world);
    renderer.render(world, depth, { terrain: all, buildings: all }, false, 0.6);
    expect([lamp.texture.label, lamp.alpha]).toEqual(['tree-street', 1]);
    renderer.destroy();
  });

  it('moves with a part of the city that changes', () => {
    const world = town();
    const depth = new DepthOrder();
    const container = new Container();
    const renderer = new DecorationRenderer(container);
    const all = { minX: 0, maxX: SIZE, minY: 0, maxY: SIZE };
    const draw = () => {
      depth.update(world);
      renderer.render(world, depth, { terrain: all, buildings: all }, false);
      return container.children.length;
    };
    const before = draw();
    for (const { id } of [...world.getStructureMap().iterStructures()]) world.getStructureMap().removeStructure(id);
    expect(draw()).toBeLessThan(before);
    renderer.destroy();
    expect(container.children).toHaveLength(0);
  });
});

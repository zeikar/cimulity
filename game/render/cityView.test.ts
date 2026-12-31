/**
 * A turned view against a city that really is built turned, on random maps, and what must not change by a turn.
 */

import { describe, expect, it } from 'vitest';
import type { Building } from '../core/Building';
import { createRng } from '../core/prng';
import { centralStations } from '../core/downtown';
import { railLines } from '../core/railway';
import { structureFootprintSize, type StructureType } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { coreOf, groundAt, seenFrom, surfaceOf, turnOf, type CityView } from './cityView';
import { ISO_CONFIG, tileToScreen, tileToScreenWithHeight } from './IsoTransform';
import { landColor } from './dataViewColors';
import { DepthOrder } from './depthOrder';
import { AXLE_DISTANCE, CarTraffic, seenCar, streetsOf } from './life/carTraffic';
import { layTrack, turnedTrack } from './railGeometry';
import { roadAutoTile } from './roadAutoTile';
import { Turn, addTurns, type Direction } from './turn';
import { zoneLookOf } from './visuals/polygon/zoneBuildings';

const DIRECTIONS = [0, 1, 2, 3] as const;
const SEEDS = [1, 2, 3, 4, 5, 6];
const [WIDTH, HEIGHT] = [17, 12];

const cellsOf = (x: number, y: number, w: number, h: number): TileCoord[] =>
  Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));

/** Hills, water, roads, zones, buildings of all sizes, structures and tracks, wherever there is room. */
function randomCity(seed: number): World {
  const random = createRng(seed);
  const below = (n: number) => Math.floor(random() * n);
  const world = new World(WIDTH, HEIGHT, { regenerate: false });
  for (let i = 0; i < 40; i++) world.getTerrain().unsafeSetVertexHeight(below(WIDTH + 1), below(HEIGHT + 1), below(4));
  const taken = new Set<number>();
  const take = (cells: TileCoord[]) => {
    if (cells.some(({ x, y }) => x >= WIDTH || y >= HEIGHT || taken.has(y * WIDTH + x))) return false;
    for (const { x, y } of cells) taken.add(y * WIDTH + x);
    return true;
  };
  for (let i = 0; i < 12; i++) {
    const footprint = cellsOf(below(WIDTH), below(HEIGHT), 1 + below(3), 1 + below(3));
    if (!take(footprint)) continue;
    const last = footprint[footprint.length - 1];
    const anchor = footprint[0];
    for (const { x, y } of footprint) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_COMMERCIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'commercial', footprint, anchor, level: 1 + below(5), density: below(3) as 0 | 1 | 2, age: 0, abandoned: false,
      frontage: (['N', 'E', 'S', 'W'] as const)[below(4)], structureRect: { ...anchor, w: last.x - anchor.x + 1, h: last.y - anchor.y + 1 },
    });
  }
  for (const type of ['central_station', 'park', 'school', 'central_station', 'water_tower', 'sky_tower'] as StructureType[]) {
    const { w, h } = structureFootprintSize(type);
    const footprint = cellsOf(below(WIDTH), below(HEIGHT), w, h);
    if (take(footprint)) world.getStructureMap().addStructure({ type, footprint, anchor: footprint[0] });
  }
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (taken.has(y * WIDTH + x)) continue;
      if (x % 4 === 0 || y % 5 === 0) world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
      else if (random() < 0.3) world.getRails().set(x, y, true);
    }
  }
  for (const { x, y, type } of world.getMap().iterateTiles()) if (type === TileType.ROAD && random() < 0.3) (random() < 0.7 ? world.getBusStops() : world.getEntrances()).set(x, y, true);
  return world;
}

const NEXT = { N: 'E', E: 'S', S: 'W', W: 'N' } as const;

/** The same city, built a quarter turn further: tile (x, y) becomes (height - 1 - y, x). Knows nothing of `Turn`. */
function builtTurned(world: World): World {
  const [w, h] = [world.getMap().getWidth(), world.getMap().getHeight()];
  const turned = new World(h, w, { regenerate: false });
  const cell = ({ x, y }: TileCoord) => ({ x: h - 1 - y, y: x });
  const lots = (cells: readonly TileCoord[]) => {
    const footprint = cells.map(cell).sort((a, b) => a.y - b.y || a.x - b.x);
    return { footprint, anchor: footprint[0] };
  };
  for (let y = 0; y <= h; y++) {
    for (let x = 0; x <= w; x++) turned.getTerrain().unsafeSetVertexHeight(h - y, x, world.getTerrain().getVertexHeight(x, y));
  }
  for (const { x, y, type, level } of world.getMap().iterateTiles()) {
    const at = cell({ x, y });
    turned.getMap().setTile(at.x, at.y, { ...createTile(at.x, at.y, type), level });
    turned.getRails().set(at.x, at.y, world.getRails().has(x, y));
    turned.getBusStops().set(at.x, at.y, world.getBusStops().has(x, y));
    turned.getEntrances().set(at.x, at.y, world.getEntrances().has(x, y));
  }
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    const { x, y, w: rw, h: rh } = building.structureRect;
    turned.getMap().getBuildings().addExistingBuilding({ ...building, ...lots(building.footprint), frontage: NEXT[building.frontage], structureRect: { x: h - y - rh, y: x, w: rh, h: rw } } as Building);
  }
  for (const { id, type, footprint } of world.getStructureMap().iterStructures()) turned.getStructureMap().addExistingStructure({ id, type, ...lots(footprint) });
  return turned;
}

const byPlace = (cells: readonly TileCoord[]) => [...cells].map(({ x, y }) => `${x},${y}`).sort();

/** All that is read of a tile and of what stands on it. */
function readAt(city: CityView, x: number, y: number): unknown {
  const isWater = (wx: number, wy: number) => city.isWater(wx, wy);
  const [map, terrain] = [city.getMap(), city.getTerrain()];
  const building = map.getBuildings().getBuildingAt(x, y);
  const structure = city.getStructureMap().getStructureAt(x, y);
  return {
    tile: [map.getTile(x, y)!.type, city.isWater(x, y), city.getRails().has(x, y), city.getBusStops().has(x, y), city.getEntrances().has(x, y)],
    corners: terrain.getTileCornerHeights(x, y),
    heights: [terrain.getVertexHeight(x, y), terrain.getTileElevation(x, y), terrain.getRenderHeight(x, y)],
    flat: [terrain.isFlatTile(x, y, isWater), terrain.isCoplanarTile(x, y, isWater)],
    building: building && [building.id, building.type, building.level, building.density, building.structureRect, byPlace(building.footprint)],
    structure: structure && [structure.id, structure.type, structure.anchor, byPlace(structure.footprint)],
    road: map.getTile(x, y)!.type === TileType.ROAD && roadAutoTile((dx, dy) => map.getTile(x + dx, y + dy)?.type === TileType.ROAD),
  };
}

/** A track that bends, ends at one station and passes another, which the random cities hardly ever have. */
function railwayTown(): World {
  const world = new World(WIDTH, HEIGHT, { regenerate: false });
  for (const [x, y] of [[2, 5], [8, 3]]) {
    const footprint = cellsOf(x, y, 2, 2);
    world.getStructureMap().addStructure({ type: 'central_station', footprint, anchor: footprint[0] });
  }
  for (const { x, y } of [...cellsOf(4, 5, 9, 1), ...cellsOf(12, 6, 1, 4)]) world.getRails().set(x, y, true);
  return world;
}

function eachTurned(run: (city: CityView, built: World, core: World, direction: Direction) => void, cities = SEEDS.map(randomCity)): void {
  for (const core of cities) {
    let built = core;
    for (const direction of DIRECTIONS) {
      run(seenFrom(core, new Turn(direction, WIDTH, HEIGHT)), built, core, direction);
      built = builtTurned(built);
    }
  }
}

describe('a turned view', () => {
  it('is the city itself on the side it opens on', () => {
    const world = randomCity(1);
    expect(seenFrom(world, new Turn(0, WIDTH, HEIGHT))).toBe(world);
  });

  it('reads like the same city built turned, on every tile and beyond the edge', () => {
    eachTurned((city, built) => {
      const map = city.getMap();
      expect([map.getWidth(), map.getHeight()]).toEqual([built.getMap().getWidth(), built.getMap().getHeight()]);
      for (let y = 0; y < map.getHeight(); y++) {
        for (let x = 0; x < map.getWidth(); x++) expect(readAt(city, x, y)).toEqual(readAt(built, x, y));
      }
      for (const [x, y] of [[-1, 0], [0, -1], [map.getWidth(), 0], [0, map.getHeight()]]) {
        expect(map.getTile(x, y)).toBeNull();
        expect(map.getBuildings().getBuildingAt(x, y)).toBeNull();
        expect(city.getStructureMap().getStructureAt(x, y)).toBeNull();
        expect(city.getRails().has(x, y)).toBe(false);
        expect(city.getBusStops().has(x, y)).toBe(false);
        expect(city.getEntrances().has(x, y)).toBe(false);
      }
    });
  });

  it('sees at once what core changes, also a building that grows', () => {
    const world = randomCity(2);
    const turn = new Turn(1, WIDTH, HEIGHT);
    const city = seenFrom(world, turn);
    const [building] = world.getMap().getBuildings().iterBuildings();
    const seen = city.getMap().getBuildings().getBuilding(building.id)!;
    const before = city.getTerrainRevision();
    expect(seen.structureRect).toEqual(turn.rect(building.structureRect));
    building.level = 5;
    building.structureRect = { ...building.structureRect, w: 1, h: 1 };
    expect([seen.level, seen.structureRect]).toEqual([5, turn.rect(building.structureRect)]);
    world.getTerrain().unsafeSetVertexHeight(3, 3, 4);
    expect(city.getTerrainRevision()).toBeGreaterThan(before);
    world.getMap().getBuildings().removeBuilding(building.id);
    expect(city.getMap().getBuildings().getBuilding(building.id)).toBeNull();
  });

  it('has a terrain revision of its own in every direction, now and after changes', () => {
    const world = randomCity(3);
    const seen = new Set<number>();
    for (let i = 0; i < 4; i++) {
      for (const direction of DIRECTIONS) seen.add(seenFrom(world, new Turn(direction, WIDTH, HEIGHT)).getTerrainRevision());
      world.getTerrain().unsafeSetVertexHeight(1, 1, world.getTerrain().getVertexHeight(1, 1) + 1);
    }
    expect(seen.size).toBe(16);
  });

  it('puts what stands there in the same order as the city built turned', () => {
    eachTurned((city, built) => {
      const ranks = [city, built].map((of) => {
        const depth = new DepthOrder();
        depth.update(of);
        return Array.from(built.getMap().iterateTiles(), ({ x, y }) => depth.zIndexAt(x, y));
      });
      // Things of which neither covers the other may change places, so only neighbours on the screen are compared.
      const map = built.getMap();
      const own = (x: number, y: number) => map.getBuildings().getBuildingAt(x, y)?.id ?? built.getStructureMap().getStructureAt(x, y)?.id;
      for (let y = 0; y + 1 < map.getHeight(); y++) {
        for (let x = 0; x + 1 < map.getWidth(); x++) {
          const [a, b] = [y * map.getWidth() + x, (y + 1) * map.getWidth() + x + 1];
          if (own(x, y) !== undefined && own(x, y) === own(x + 1, y + 1)) continue;
          expect(Math.sign(ranks[0][a] - ranks[0][b])).toBe(Math.sign(ranks[1][a] - ranks[1][b]));
        }
      }
    });
  });
});

describe('picking the ground', () => {
  it('gives the tile of core whose middle is drawn there, on flat ground and from every side', () => {
    const world = new World(WIDTH, HEIGHT, { regenerate: false });
    for (const direction of DIRECTIONS) {
      const turn = new Turn(direction, WIDTH, HEIGHT);
      const city = seenFrom(world, turn);
      for (const tile of cellsOf(0, 0, WIDTH, HEIGHT)) {
        const at = turn.tile(tile);
        const top = tileToScreenWithHeight(at, city.getTerrain().getRenderHeight(at.x, at.y));
        expect(groundAt({ x: top.x, y: top.y + ISO_CONFIG.TILE_HEIGHT / 2 }, city)).toEqual(tile);
      }
      expect(groundAt({ x: 0, y: -400 }, city)).toBeNull();
    }
  });

  it('gives what the city built turned gives, on hills', () => {
    eachTurned((city, built) => {
      const random = createRng(9);
      for (let i = 0; i < 150; i++) {
        const point = { x: (random() - 0.5) * 1000, y: random() * 500 };
        const tile = groundAt(point, built);
        expect(groundAt(point, city)).toEqual(tile && turnOf(city).coreTile(tile));
      }
    });
  });

  it('gives a lot for its floor and for the walls that hold it up or hold the hill back, from every side from which one sees them', () => {
    const world = new World(12, 12, { regenerate: false });
    const lots = [{ x: 3, y: 5, frontage: 'N' }, { x: 7, y: 5, frontage: 'S' }] as const;
    // Two steps below its street the land lies behind the one, and two above it behind the other.
    for (let y = 0; y <= 12; y++) for (let x = 0; x <= 12; x++) world.getTerrain().unsafeSetVertexHeight(x, y, x < 6 ? (y > 5 ? 2 : 4) : (y > 5 ? 4 : 6));
    for (const { frontage, ...at } of lots) {
      world.getMap().setTile(at.x, at.y, createTile(at.x, at.y, TileType.ZONE_COMMERCIAL));
      world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage, structureRect: { ...at, w: 1, h: 1 } });
    }
    const seen = { low: 0, high: 0 };
    for (const direction of DIRECTIONS) {
      const turn = new Turn(direction, 12, 12), city = seenFrom(world, turn);
      const at = (x: number, y: number, height: number) => groundAt(tileToScreenWithHeight(turn.point({ x, y }), height), city);
      const isBefore = (way: TileCoord) => { const { x, y } = turn.way(way); return x + y > 0; };
      if (isBefore({ x: 0, y: 1 })) {
        seen.low++;
        for (const { x, y } of lots) expect(at(x + 0.5, y + 0.5, 4)).toEqual({ x, y });
        for (const height of [2.3, 3, 3.7]) expect(at(3.5, 6, height)).toEqual({ x: 3, y: 5 });
        expect(at(3.5, 6.2, 2)).toEqual({ x: 3, y: 6 });
        for (const height of [4.3, 5, 5.7]) expect(at(7.5, 5, height)).toEqual({ x: 7, y: 5 });
        expect(at(7.5, 4.8, 6)).toEqual({ x: 7, y: 4 });
      } else {
        seen.high++;
        for (const [u, v] of [[0.5, 0.5], [0.2, 0.7], [0.8, 0.3]]) expect(at(3 + u, 5 + v, 4)).toEqual({ x: 3, y: 5 });
        // Its wall looks away, and the hill hides that of the other: there is the land before it.
        expect(at(3.5, 6, 3)).not.toEqual({ x: 3, y: 6 });
        expect(at(7.5, 4.8, 6)).toEqual({ x: 7, y: 4 });
      }
    }
    expect(seen).toEqual({ low: 2, high: 2 });
  });

  it('gives a lot for the wall that ends half way along its edge, where the ground beyond rises past the floor', () => {
    const world = new World(12, 12, { regenerate: false });
    for (let y = 0; y <= 12; y++) for (let x = 0; x <= 12; x++) world.getTerrain().unsafeSetVertexHeight(x, y, x <= 5 ? 3 : 4);
    const at = { x: 5, y: 5 };
    world.getMap().setTile(5, 5, createTile(5, 5, TileType.ZONE_COMMERCIAL));
    world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...at, w: 1, h: 1 } });
    // Its floor is 3.5 high, the land before it 3 at the left end and 4 at the right one.
    for (const [x, height] of [[5.1, 3.3], [5.2, 3.35], [5.3, 3.4]]) expect(groundAt(tileToScreenWithHeight({ x, y: 6 }, height), world)).toEqual(at);
    expect(groundAt(tileToScreenWithHeight({ x: 5.1, y: 6.1 }, 3.1), world)).toEqual({ x: 5, y: 6 });
  });
});

describe('what a turn does not change', () => {
  it('is the form, the quarter and the variant of a building', () => {
    eachTurned((city, _, core) => {
      const look = (of: CityView, id: number) => {
        // The size and the way of the street turn with the picture.
        const { w, h, street, ...rest } = zoneLookOf({ ...pick(of, id), turn: turnOf(of) });
        return { ...rest, size: [w, h].sort(), alongStreet: street && turnOf(of).direction % 2 === 1 ? (street === 'x' ? 'y' : 'x') : street };
      };
      const pick = (of: CityView, id: number) => {
        const { type, level, density, structureRect, frontage } = of.getMap().getBuildings().getBuilding(id)!;
        return { id, type, level, density, structureRect, frontage };
      };
      for (const { id } of core.getMap().getBuildings().iterBuildings()) expect(look(city, id)).toEqual(look(core, id));
    });
  });

  it('is the colour of the land, also under a building, whose value is measured at its street corner', () => {
    eachTurned((city, _, core) => {
      core.recomputeLandValue();
      for (const tile of cellsOf(0, 0, WIDTH, HEIGHT)) {
        const at = turnOf(city).tile(tile);
        expect(landColor(city, at.x, at.y)).toBe(landColor(core, tile.x, tile.y));
      }
    });
  });

  it('is the way of a track: every point of it lies on the same ground', () => {
    let [gates, platforms] = [0, 0];
    eachTurned((city, built, core) => {
      const turn = turnOf(city);
      for (const line of railLines(core.getRails(), centralStations(core.getStructureMap().iterStructures()))) {
        const track = layTrack(line, WIDTH, core.getTerrain());
        const turned = turnedTrack(track, turn);
        turned.tiles.forEach((tile, i) => {
          expect(turn.coreTile(tile)).toEqual({ x: track.tiles[i].x, y: track.tiles[i].y });
          expect(built.getRails().has(tile.x, tile.y)).toBe(true);
          tile.points.forEach((point, j) => {
            const was = track.tiles[i].points[j];
            expect(turn.corePoint(point).x).toBeCloseTo(was.x);
            expect(turn.corePoint(point).y).toBeCloseTo(was.y);
            expect(point.z).toBe(was.z);
            // The place beside it, too.
            const beside = turn.corePoint({ x: point.x + point.nx, y: point.y + point.ny });
            expect(beside.x).toBeCloseTo(was.x + was.nx);
            expect(beside.y).toBeCloseTo(was.y + was.ny);
          });
        });
        gates += turned.gates.length;
        platforms += turned.platforms.length;
        for (const { x, y, side } of turned.gates) {
          expect(built.getStructureMap().getStructureAt(x, y)?.type).toBe('central_station');
          expect(built.getRails().has(x + side.dx, y + side.dy)).toBe(true);
        }
        for (const { tile, side } of turned.platforms) {
          expect(turned.tiles).toContain(tile);
          const { x, y, nx, ny } = tile.points[Math.floor(tile.points.length / 2)];
          expect(built.getStructureMap().getStructureAt(Math.floor(x + nx * side), Math.floor(y + ny * side))?.type).toBe('central_station');
        }
      }
    }, [...SEEDS.map(randomCity), railwayTown()]);
    expect(Math.min(gates, platforms)).toBeGreaterThanOrEqual(4);
  });

  it('is a car: it drives on, on a road of the picture', () => {
    const core = randomCity(4);
    // All roads busy.
    const streets = { ...streetsOf(core), traffic: () => 255 };
    const traffic = new CarTraffic(3);
    const view = { left: -5000, right: 5000, top: -5000, bottom: 5000, zoom: 1 };
    for (const direction of [0, 1, 2, 3, 0] as const) {
      const turn = new Turn(direction, WIDTH, HEIGHT);
      const city = seenFrom(core, turn);
      const before = traffic.cars.map((car) => car);
      traffic.step(0, streets, view, turn);
      expect(traffic.cars.slice(0, before.length)).toEqual(before);
      for (const car of traffic.cars) {
        const seen = seenCar(car, turn);
        expect(city.getMap().getTile(seen.x, seen.y)!.type).toBe(TileType.ROAD);
        expect(turn.corePoint(seen.front).x).toBeCloseTo(car.front.x);
        if (Math.abs(car.to - car.from) !== 2) continue;
        // Straight on, it leaves its tile the way it points: north, east, south or west.
        const way = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }][seen.to];
        expect((seen.front.x - seen.rear.x) * way.x + (seen.front.y - seen.rear.y) * way.y).toBeCloseTo(AXLE_DISTANCE);
      }
    }
  });

  it('is where cars appear: in the part of the picture that the window shows', () => {
    const streets = { ...streetsOf(randomCity(4)), traffic: () => 255 };
    for (const direction of DIRECTIONS) {
      const turn = new Turn(direction, WIDTH, HEIGHT);
      const middle = tileToScreen(turn.point({ x: 0.5, y: 0.5 }));
      const traffic = new CarTraffic(3);
      traffic.step(0, streets, { left: middle.x - 60, right: middle.x + 60, top: middle.y - 60, bottom: middle.y + 60, zoom: 1 }, turn);
      expect(traffic.cars.length).toBeGreaterThan(0);
      // Some margin, and half a tile.
      for (const car of traffic.cars) expect(Math.abs(tileToScreen(seenCar(car, turn).front).x - middle.x)).toBeLessThan(160);
    }
  });
});

describe('Turn', () => {
  it('goes there and back, and four quarters are none', () => {
    for (const direction of DIRECTIONS) {
      const turn = new Turn(direction, WIDTH, HEIGHT);
      for (const tile of cellsOf(0, 0, WIDTH, HEIGHT)) {
        const at = turn.tile(tile);
        expect(turn.coreTile(at)).toEqual(tile);
        expect(at.x >= 0 && at.x < turn.width && at.y >= 0 && at.y < turn.height).toBe(true);
        // The middle of a tile stays its middle.
        expect(turn.point({ x: tile.x + 0.5, y: tile.y + 0.5 })).toEqual({ x: at.x + 0.5, y: at.y + 0.5 });
      }
      expect(turn.coreRect(turn.rect({ x: 3, y: 2, w: 4, h: 1 }))).toEqual({ x: 3, y: 2, w: 4, h: 1 });
      expect(addTurns(addTurns(direction, 1), 3)).toBe(direction);
      expect(addTurns(direction, -1)).toBe((direction + 3) % 4);
    }
  });

  it('turns clockwise: the lower right side of the map comes to the lower left', () => {
    const turn = new Turn(1, WIDTH, HEIGHT);
    expect(turn.way({ x: 1, y: 0 })).toEqual({ x: 0, y: 1 });
    expect(turn.offset(tileToScreen({ x: 1, y: 0 }))).toEqual(tileToScreen({ x: 0, y: 1 }));
    // The corner that was on top is on the right.
    expect(turn.tile({ x: 0, y: 0 })).toEqual({ x: turn.width - 1, y: 0 });
  });

  it('is found again in the view, with the city behind it', () => {
    const world = randomCity(1);
    const turn = new Turn(2, WIDTH, HEIGHT);
    expect(coreOf(seenFrom(world, turn))).toBe(world);
    expect(turnOf(seenFrom(world, turn))).toBe(turn);
    expect(turnOf(world).direction).toBe(0);
  });
});

describe('the land that the city began on', () => {
  const SIDE = 12;

  it.each([[8, 0, 20, 12], [0, 8, 12, 20], [0, 0, 20, 12], [0, 0, 12, 20]].flatMap(([x, y, w, h]) => DIRECTIONS.map((direction) => ({ x, y, w, h, direction }))))('lies in the picture as it did alone: from $x, $y on a map of $w by $h, seen from side $direction', ({ x, y, w, h, direction }) => {
    const [alone, now] = [new Turn(direction, SIDE, SIDE), new Turn(direction, w, h, { x, y })];
    expect(alone.began).toEqual({ x: 0, y: 0 });
    for (const tile of cellsOf(0, 0, SIDE, SIDE)) {
      const [then, moved] = [alone.tile(tile), now.tile({ x: tile.x + x, y: tile.y + y })];
      expect({ x: moved.x - now.began.x, y: moved.y - now.began.y }).toEqual(then);
      expect(now.place({ x: tile.x + x, y: tile.y + y })).toEqual(tile);
    }
  });

  it('is known to the view from every side, also after a new city', () => {
    const world = new World(SIDE + 8, SIDE, { regenerate: false });
    expect(turnOf(world)).toBe(turnOf(new World(3, 3, { regenerate: false })));
    world.setOrigin({ x: 8, y: 0 });
    expect(turnOf(world).place({ x: 9, y: 3 })).toEqual({ x: 1, y: 3 });
    expect(turnOf(world)).toBe(turnOf(world));
    expect(turnOf(seenFrom(world, new Turn(2, SIDE + 8, SIDE, world.getOrigin()))).place({ x: 9, y: 3 })).toEqual({ x: 1, y: 3 });
    world.reset({ regenerate: false });
    expect(turnOf(world).place({ x: 9, y: 3 })).toEqual({ x: 9, y: 3 });
  });
});

describe('surfaceOf', () => {
  /** Water in the rows 4 to 6 and a street over it, from a bank that is one step higher. */
  const world = new World(12, 12, { regenerate: false });
  for (let vx = 0; vx <= 12; vx++) for (let vy = 0; vy <= 12; vy++) world.getTerrain().unsafeSetVertexHeight(vx, vy, vy < 4 ? 2 : vy < 7 ? 0 : 1);
  for (let y = 2; y < 9; y++) world.getMap().setTile(5, y, createTile(5, y, TileType.ROAD));

  it('is the bridge where a road crosses water, and the ground everywhere else', () => {
    const surface = surfaceOf(world);
    expect(surface.getTileCornerHeights(5, 3)).toEqual({ topH: 2, rightH: 2, bottomH: 1, leftH: 1 });
    expect(surface.getTileCornerHeights(5, 5)).toEqual({ topH: 1, rightH: 1, bottomH: 1, leftH: 1 });
    expect(surface.getRenderHeight(5, 5)).toBe(1);
    expect(surface.getTileCornerHeights(6, 5)).toEqual({ topH: 0, rightH: 0, bottomH: 0, leftH: 0 });
    expect(surface.getVertexHeight(5, 5)).toBe(0);
  });

  it.each(DIRECTIONS)('is what one points at, seen from side %i', (direction) => {
    const turn = new Turn(direction, 12, 12);
    const city = seenFrom(world, turn);
    for (let y = 2; y < 9; y++) {
      const tile = turn.tile({ x: 5, y });
      const { topH, rightH, bottomH, leftH } = surfaceOf(city).getTileCornerHeights(tile.x, tile.y);
      const middle = tileToScreenWithHeight({ x: tile.x + 0.5, y: tile.y + 0.5 }, (topH + rightH + bottomH + leftH) / 4);
      expect(groundAt(middle, city)).toEqual({ x: 5, y });
    }
  });
});

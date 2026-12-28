import { describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { drawingKey, ghostsOf, parksOf, placeOf } from './structureLook';
import { Turn } from './turn';

const SIZE = 16;
/** A park of 7x6 tiles below a street, and one more tile that is not in it. */
function town(): World {
  const world = new World(SIZE, SIZE, { regenerate: false });
  for (let x = 0; x < SIZE; x++) road(world, x, 3);
  for (let y = 4; y < 10; y++) for (let x = 4; x < 11; x++) park(world, x, y);
  park(world, 13, 13);
  return world;
}
function road(world: World, x: number, y: number): void {
  world.getMap().setTile(x, y, createTile(x, y, TileType.ROAD));
}
function park(world: World, x: number, y: number): void {
  world.getMap().setTile(x, y, createTile(x, y, TileType.PARK));
  world.getStructureMap().addStructure({ type: 'park', footprint: [{ x, y }], anchor: { x, y } });
}
function groundsOf(world: World, turn = new Turn(0, SIZE, SIZE)) {
  const city = seenFrom(world, turn);
  return [...city.getStructureMap().iterStructures()].map((structure) => ({ ...structure, ground: placeOf(city, structure).ground! }));
}

describe('the look of a park', () => {
  it('has the same paths, hedges and scenes from every side', () => {
    const world = town();
    const places = ([0, 1, 2, 3] as const).map((direction) => {
      const turn = new Turn(direction, SIZE, SIZE);
      const inCore = (x: number, y: number) => { const p = turn.corePoint({ x, y }); return `${(p.x + 1e-6).toFixed(3)},${(p.y + 1e-6).toFixed(3)}`; };
      return groundsOf(world, turn).flatMap(({ anchor: { x, y }, ground: { look, joins, part, ways = [], spurs = [], halfway, flowers } }) => {
        const hedges = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]].filter((_, i) => !joins[i]).map(([u, v]) => `hedge ${inCore(x + u, y + v)}`);
        return [
          ...hedges,
          ...[...ways, ...spurs.flat(), ...(halfway ? [halfway] : [])].map(([u, v]) => `path ${inCore(x + u, y + v)}`),
          `${look} ${flowers} ${inCore(x + 0.5, y + 0.5)}`,
          ...(part ? [`scene ${inCore(x - part.x + part.size / 2, y - part.y + part.size / 2)}`] : []),
        ];
      }).sort();
    });
    expect(places[0].filter((place) => place.startsWith('scene')).length).toBeGreaterThan(8);
    for (const other of places.slice(1)) expect(other).toEqual(places[0]);
  });

  it('gets a gate when a street comes beside it, which another key of its drawing says', () => {
    const world = town();
    const keys = () => {
      const parks = parksOf(world);
      return [...world.getStructureMap().iterStructures()].map((structure) => drawingKey(structure, placeOf(world, structure, parks)));
    };
    const gates = () => groundsOf(world).filter(({ anchor, ground }) => anchor.y === 9 && [...(ground.ways ?? []), ...(ground.spurs ?? []).flat()].some(([, v]) => v === 1)).length;
    const before = keys();
    expect(gates()).toBe(0);
    for (let x = 0; x < SIZE; x++) road(world, x, 10);
    expect(gates()).toBeGreaterThan(0);
    expect(keys()).not.toEqual(before);
  });

  it('is dark at a fair without power beside the park, wherever in it the fair is', () => {
    const world = new World(64, 64, { regenerate: false });
    for (let y = 1; y < 63; y++) for (let x = 1; x < 11; x++) park(world, x, y);
    const fairs = () => groundsOf(world, new Turn(0, 64, 64)).filter(({ ground }) => ground.look === 'fair').map(({ ground }) => ground.dark);
    expect(new Set(fairs())).toEqual(new Set([true]));
    world.getPowerMap().isPowered = (x, y) => x === 11 && y === 40;
    expect(new Set(fairs())).toEqual(new Set([false]));
    world.getPowerMap().isPowered = () => false;
    expect(new Set(fairs())).toEqual(new Set([true]));
  });

  it('is worked out once for each side of the city, because every frame asks for it', () => {
    const world = town();
    const parks = parksOf(world);
    const [first] = world.getStructureMap().iterStructures();
    const groundFrom = (direction: 0 | 1) => { const city = seenFrom(world, new Turn(direction, SIZE, SIZE)); return placeOf(city, city.getStructureMap().getStructure(first.id)!, parks).ground!; };
    const ground = groundFrom(0);
    expect(groundFrom(0)).toBe(ground);
    expect(groundFrom(1).joins).toEqual([ground.joins[3], ...ground.joins.slice(0, 3)]);
  });

  it('shows in a preview the parks that change with it, and no other', () => {
    const world = town();
    const ghosts = (x: number, y: number) => ghostsOf(world, { type: 'park', anchors: [{ x, y }], refused: false }).map(({ anchor }) => anchor);
    expect(ghosts(13, 1)).toEqual([{ x: 13, y: 1 }]);
    const joined = ghosts(11, 5);
    expect(joined).toContainEqual({ x: 10, y: 5 });
    expect(joined).not.toContainEqual({ x: 13, y: 13 });
    expect(joined.length).toBeLessThan(20);
    expect(ghostsOf(world, { type: 'park', anchors: [{ x: 11, y: 5 }], refused: true })).toHaveLength(1);
  });
});

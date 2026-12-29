import { describe, expect, it, vi } from 'vitest';
import { remembered } from './remembered';
import { TileType, createTile } from './Tile';
import { World } from './World';

const SIZE = 8;
const town = () => new World(SIZE, SIZE, { regenerate: false });

describe('remembered', () => {
  it('counts again once what it depends on is another, and for every city on its own', () => {
    let at = 1;
    const count = vi.fn((world: World): number | undefined => (world === a ? undefined : at));
    const [a, b] = [town(), town()];
    const known = remembered(() => at, count);
    expect([known(a), known(a), known(b), known(b)]).toEqual([undefined, undefined, 1, 1]);
    expect(count).toHaveBeenCalledTimes(2);
    at = 2;
    expect([known(b), known(b)]).toEqual([2, 2]);
    expect(count).toHaveBeenCalledTimes(3);
  });
});

/** Each must change what is remembered of the land, also when it is undone right after. */
describe('World.getLandRevision', () => {
  const grass = createTile(2, 2, TileType.GRASS);
  it.each<[string, (world: World) => void]>([
    ['a tile', (world) => { world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD)); }],
    ['a tile of a tool', (world) => { world.getMap().setTileAndReconcile(2, 2, createTile(2, 2, TileType.ROAD)); }],
    ['a tile there and back', (world) => { for (const tile of [createTile(2, 2, TileType.ROAD), grass]) world.getMap().setTile(2, 2, tile); }],
    ['the ground', (world) => world.getTerrain().unsafeSetVertexHeight(2, 2, 3)],
    ['other ground', (world) => world.regenerateTerrain(1, 'lakes')],
    ['a track', (world) => world.getRails().set(2, 2, true)],
    ['a new city', (world) => world.reset({ regenerate: false })],
  ])('rises with %s', (_, change) => {
    const world = town();
    const before = world.getLandRevision();
    change(world);
    expect(world.getLandRevision()).toBeGreaterThan(before);
  });

  it('stays while time passes', () => {
    const world = town();
    const before = world.getLandRevision();
    for (let day = 0; day < 10; day++) world.tick();
    expect(world.getLandRevision()).toBe(before);
  });
});

describe('the revision of the buildings and of the structures', () => {
  const at = { x: 1, y: 1 }, footprint = [at];

  it('rises when one comes, gets another lot or goes', () => {
    const buildings = town().getMap().getBuildings();
    const home = { type: 'residential', level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', footprint, anchor: at, structureRect: { ...at, w: 1, h: 1 } } as const;
    const seen = [buildings.revision];
    const after = (change: () => unknown) => { change(); seen.push(buildings.revision); };
    after(() => buildings.addBuilding({ ...home, footprint: [at] }));
    after(() => buildings.setLot(buildings.getAllBuildings()[0], { ...at, w: 1, h: 2 }));
    after(() => buildings.removeBuilding(buildings.getAllBuildings()[0].id));
    after(() => buildings.addExistingBuilding({ ...home, id: 7, footprint: [at] }));
    after(() => buildings.clear());
    expect(seen).toEqual([...new Set(seen)].sort((a, b) => a - b));
  });

  it('rises when one comes or goes', () => {
    const structures = town().getStructureMap();
    const seen = [structures.revision];
    const after = (change: () => unknown) => { change(); seen.push(structures.revision); };
    after(() => structures.addStructure({ type: 'park', anchor: at, footprint }));
    after(() => structures.removeStructure(structures.getAllStructures()[0].id));
    after(() => structures.addExistingStructure({ id: 7, type: 'park', anchor: at, footprint }));
    after(() => structures.clear());
    expect(seen).toEqual([...new Set(seen)].sort((a, b) => a - b));
  });
});

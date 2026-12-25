import { describe, expect, it } from 'vitest';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { streetLight } from './StreetGlow';
import { Turn } from './turn';

const [WIDTH, HEIGHT] = [16, 9];
const STREET = 5;
const at = (x: number, y: number) => y * WIDTH + x;

/** A street with a gap at x = 9 and a shop on both parts, of which only the left one has power. */
function town(): World {
  const world = new World(WIDTH, HEIGHT, { regenerate: false });
  for (let x = 0; x < WIDTH; x++) if (x !== 9) world.getMap().setTile(x, STREET, createTile(x, STREET, TileType.ROAD));
  for (const x of [5, 13]) {
    const lot = { x, y: STREET - 1 };
    world.getMap().setTile(lot.x, lot.y, createTile(lot.x, lot.y, TileType.ZONE_COMMERCIAL));
    world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [lot], anchor: lot, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...lot, w: 1, h: 1 } });
  }
  const footprint = [3, 4].flatMap((y) => [0, 1].map((x) => ({ x, y })));
  world.getStructureMap().addStructure({ type: 'power_plant', footprint, anchor: footprint[0] });
  world.recomputePower();
  return world;
}

describe('the light of the streets on the ground', () => {
  it('lies round a road with power beside a building or a structure', () => {
    const light = streetLight(town());
    // Blurred over 3 x 3, so the tile itself keeps a quarter.
    expect([light[at(5, STREET)], light[at(4, STREET)], light[at(5, STREET + 1)], light[at(6, STREET - 1)]]).toEqual([1 / 4, 1 / 8, 1 / 8, 1 / 16]);
    // Two lit tiles side by side, the first at the edge of the map.
    expect(light[at(0, STREET)]).toBe(3 / 8);
  });

  it('is not on a road beside nothing, nor beside a building without power', () => {
    const light = streetLight(town());
    expect(town().getPowerMap().isPowered(8, STREET)).toBe(true);
    for (let y = 0; y < HEIGHT; y++) for (let x = 7; x < WIDTH; x++) expect(light[at(x, y)]).toBe(0);
  });

  it.each([1, 2, 3] as const)('is on the same tiles after %d quarter turns', (direction) => {
    const turn = new Turn(direction, WIDTH, HEIGHT);
    const [light, turned] = [streetLight(town()), streetLight(seenFrom(town(), turn))];
    expect(turned).toHaveLength(light.length);
    turned.forEach((value, i) => {
      const { x, y } = turn.coreTile({ x: i % turn.width, y: Math.floor(i / turn.width) });
      expect(value).toBe(light[at(x, y)]);
    });
  });
});

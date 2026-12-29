import { Container, type BufferImageSource, type Mesh, type MeshGeometry } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom, type CityView } from './cityView';
import { DistrictLight } from './DistrictLight';
import { StreetGlow, streetLight } from './StreetGlow';
import { Turn } from './turn';
import { daylightAt } from './visuals/style/daylight';
import { WetStreets } from './WetStreets';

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

  it('lies on a new bridge, not on the water below it', () => {
    const world = town();
    world.getMap().setTile(8, STREET, createTile(8, STREET, TileType.GRASS));
    world.getTerrain().unsafeSetVertexHeight(9, STREET, 0);
    const container = new Container();
    const glow = new StreetGlow(container);
    const heightOf = (x: number, y: number, revision: number) => {
      glow.render(world, revision, 1);
      return (container.children[0] as Mesh<MeshGeometry>).geometry.positions[(y * (WIDTH + 1) + x) * 2 + 1];
    };
    const water = heightOf(9, STREET, 1);
    world.getMap().setTile(9, STREET, createTile(9, STREET, TileType.ROAD));
    expect(heightOf(9, STREET, 2)).toBe(water - ELEVATION_HEIGHT);
    world.getMap().setTile(9, STREET, createTile(9, STREET, TileType.GRASS));
    expect(heightOf(9, STREET, 3)).toBe(water);
    glow.destroy();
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

describe('a picture with pixels for each tile, on a map that is longer than it is wide', () => {
  const pictureOf = ({ width, height, resource }: BufferImageSource) => ({ width, height, resource });
  const landOf = ({ geometry }: Mesh) => [...['aPosition', 'aUV'].map((name) => geometry.getBuffer(name).data), geometry.indexBuffer.data];
  const sources = (mesh: Mesh, names: string[]) => names.map((name) => pictureOf((mesh.shader!.resources as Record<string, BufferImageSource>)[name]));

  it.each<[string, () => (view: CityView) => unknown]>([
    ['StreetGlow', () => {
      const [parent, revisions] = [new Container(), { last: 0 }];
      const glow = new StreetGlow(parent);
      return (view) => {
        glow.render(view, ++revisions.last, 1);
        const mesh = parent.children[0] as Mesh<MeshGeometry>;
        return [landOf(mesh), pictureOf(mesh.texture.source as BufferImageSource)];
      };
    }],
    ['DistrictLight', () => {
      const [ground, above, revisions] = [new Container(), new Container(), { last: 0 }];
      const light = new DistrictLight(ground, above);
      return (view) => {
        light.render(view, ++revisions.last, 1, daylightAt(12), 0, 1);
        return [ground, above].map(({ children: [mesh] }) => [landOf(mesh as Mesh), sources(mesh as Mesh, ['uBefore', 'uCity'])]);
      };
    }],
    ['WetStreets', () => {
      const [parent, revisions] = [new Container(), { last: 0 }];
      const streets = new WetStreets(parent);
      return (view) => {
        streets.render(view, ++revisions.last, { wet: 1, falling: 0, street: 1, sky: 0, low: false, zoom: 1 }, 0.1);
        return parent.children.map((mesh) => sources(mesh as Mesh, ['uStreets']));
      };
    }],
  ])('is after a turn as if it was made for that side: %s', (_, make) => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const world = town();
    const turned = make();
    turned(world);
    for (const side of [1, 2, 3, 0] as const) {
      const view = seenFrom(world, new Turn(side, WIDTH, HEIGHT));
      expect(turned(view)).toEqual(make()(view));
    }
  });
});

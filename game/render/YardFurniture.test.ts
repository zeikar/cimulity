import { describe, expect, it, vi } from 'vitest';
import { Container, type Graphics, type GraphicsContext } from 'pixi.js';
import { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { seenFrom } from './cityView';
import { tileToScreenWithHeight } from './IsoTransform';
import { TileRenderer } from './TileRenderer';
import { Turn, type Direction } from './turn';
import { getLampGlowTexture, showOwnLights } from './visuals/polygon/faceTexture';
import { NOON, daylightAt } from './visuals/style/daylight';
import { DepthOrder } from './depthOrder';
import { LotGround } from './LotGround';
import { YardFurniture } from './YardFurniture';

// Without a browser there are no pictures: a dot marks where the foot of a thing is.
vi.mock('./visuals/polygon/faceTexture', async (original) => ({
  ...(await original<typeof import('./visuals/polygon/faceTexture')>()),
  drawYardProp: (gfx: GraphicsContext, _prop: string, { x, y }: { x: number; y: number }) => gfx.rect(x, y, 0, 0).fill(DOT),
}));
const DOT = 0x123456;

const SIZE = 8;
const block = (x: number, y: number, w: number, h: number): TileCoord[] => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));

/** Everything drawn on the ground in the order of the picture: the feet of things, or what covers ground. */
function drawnGround(world: World, direction: Direction): { feet: { x: number; y: number }[]; isFlat: boolean }[] {
  const ground = new Container({ sortableChildren: true });
  new TileRenderer(ground, new Container()).render(seenFrom(world, new Turn(direction, SIZE, SIZE)), undefined, null, false, 1);
  const inOrder = (node: Container): Graphics[] => {
    node.sortChildren();
    return node.children.length > 0 ? node.children.flatMap(inOrder) : 'context' in node ? [node as Graphics] : [];
  };
  return inOrder(ground).map(({ context }) => {
    const parts = context.instructions.flatMap((part) => (part.action === 'fill' ? [part.data] : []));
    const dots = parts.filter(({ style }) => style.color === DOT);
    return {
      feet: dots.flatMap(({ path }) => path.instructions.filter(({ action }) => action === 'rect').map(({ data: [x, y] }) => ({ x, y }))),
      isFlat: parts.length > dots.length,
    };
  });
}

function addShop(world: World, x: number, y: number, h: number): void {
  world.getMap().getBuildings().addBuilding({
    type: 'commercial', footprint: block(x, y, 1, h), anchor: { x, y }, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: y + h - 1, w: 1, h: 1 },
  });
}

describe('the lamps of a cafe', () => {
  it('shine above the ground, from its place and only with power', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    // The patch from 6, 0 on is a cafe garden.
    addShop(world, 6, 0, 3);
    const isPowered = vi.spyOn(world.getPowerMap(), 'isPowered').mockReturnValue(true);
    const lights = (hidden: boolean, direction: Direction = 0, action = 'texture') => {
      const buildings = new Container();
      const lots = new LotGround(() => null), depth = new DepthOrder();
      const city = seenFrom(world, new Turn(direction, SIZE, SIZE));
      const furniture = new YardFurniture(new Container(), buildings, lots);
      depth.update(city);
      furniture.render(city, 0, undefined, 1, hidden, depth);
      const parts = buildings.children.map((child) => (child as Graphics).context.instructions.filter((part) => part.action === action).length);
      furniture.destroy();
      expect(buildings.children).toEqual([]);
      return parts.reduce((sum, count) => sum + count, 0);
    };
    // On the ground and round the bulbs, on both tiles.
    expect(lights(false)).toBe(4);
    // There are ten bulbs. From every side the parasol before one of the strings hides most of it, and the other string is free.
    for (const direction of [0, 1, 2, 3] as const) {
      expect(lights(false, direction, 'fill')).toBeGreaterThanOrEqual(5);
      expect(lights(false, direction, 'fill')).toBeLessThan(8);
    }
    expect(lights(true)).toBe(0);
    isPowered.mockReturnValue(false);
    expect(lights(false)).toBe(0);
  });

  it('come and go with the street lamps', () => {
    const strongest = () => Math.max(...(getLampGlowTexture().source.resource as Uint8Array));
    expect(strongest()).toBe(0);
    showOwnLights(daylightAt(23));
    expect(strongest()).toBeGreaterThan(200);
    showOwnLights(NOON);
    expect(strongest()).toBe(0);
  });
});

describe.each([0, 1, 2, 3] as const)('what stands in the yards, seen from side %i', (direction) => {
  it('is drawn after all ground, also after higher land behind it and the paving of other yards', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    // Two yards side by side that end at different tiles, with land that rises round them.
    addShop(world, 3, 3, 3);
    addShop(world, 4, 3, 2);
    for (const { x, y } of block(0, 0, SIZE + 1, SIZE + 1)) world.getTerrain().unsafeSetVertexHeight(x, y, x >= 3 && x <= 5 && y >= 3 && y <= 6 ? 1 : 2);
    const drawn = drawnGround(world, direction);
    const firstFeet = drawn.findIndex(({ feet }) => feet.length > 0);
    expect(firstFeet).toBeGreaterThan(0);
    expect(drawn.slice(firstFeet).filter(({ isFlat }) => isFlat)).toEqual([]);
  });

  it('is drawn from the back to the front, tile by tile, also between two yards', () => {
    const world = new World(SIZE, SIZE, { regenerate: false });
    addShop(world, 3, 2, 4);
    addShop(world, 4, 2, 4);
    const turn = new Turn(direction, SIZE, SIZE);
    const height = world.getTerrain().getRenderHeight(3, 3);
    const depths = drawnGround(world, direction).filter(({ feet }) => feet.length > 0).map(({ feet }) => {
      const tile = block(3, 2, 2, 3).map((cell) => turn.tile(cell)).find(({ x, y }) => feet.every((foot) => {
        const middle = tileToScreenWithHeight({ x: x + 0.5, y: y + 0.5 }, height);
        return Math.abs(foot.x - middle.x) / 32 + Math.abs(foot.y - middle.y) / 16 < 1 + 1e-6;
      }));
      expect(tile, JSON.stringify(feet)).toBeDefined();
      return tile!.x + tile!.y;
    });
    expect(depths).toHaveLength(6);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));
  });

  it('lies also round a tower of homes, whose lot has no yard', () => {
    const drawn = ([1, 2] as const).map((density) => {
      const world = new World(SIZE, SIZE, { regenerate: false });
      world.getMap().getBuildings().addBuilding({
        type: 'residential', footprint: block(3, 3, 2, 2), anchor: { x: 3, y: 3 }, level: 5, density, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 3, y: 3, w: 2, h: 2 },
      });
      return drawnGround(world, direction);
    });
    expect(drawn.map((ground) => ground.flatMap(({ feet }) => feet).length)).toEqual([0, 1]);
    // The ways and the pool.
    expect(drawn[1].filter(({ isFlat }) => isFlat).length).toBe(drawn[0].filter(({ isFlat }) => isFlat).length + 1);
  });
});

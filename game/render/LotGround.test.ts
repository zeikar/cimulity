import { describe, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import type { Building } from '../core/Building';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { covers } from './buildingPick';
import type { DataView } from './dataView';
import { projectTileCornerScreen } from './IsoTransform';
import { TileRenderer } from './TileRenderer';
import { Turn, type Direction } from './turn';
import { SHADOW_Z } from './visuals/polygon/paintKit';
import { lotWalls } from './visuals/polygon/retainingWall';

vi.mock('./visuals/polygon/faceTexture', async (original) => ({ ...(await original<object>()), drawYardProp: () => {} }));
vi.mock('./visuals/polygon/retainingWall', async (original) => {
  const real = await original<typeof import('./visuals/polygon/retainingWall')>();
  return { ...real, lotWalls: vi.fn(real.lotWalls) };
});

const SIZE = 30;
const ROWS = [3, 8, 13, 18, 23];

/** A hillside that falls a step every two tiles, with shops above and below each of its streets. */
class Hillside {
  readonly world = new World(SIZE, SIZE, { regenerate: false });
  readonly buildings = new Container();
  readonly tiles = new TileRenderer(new Container(), this.buildings);
  private turn = new Turn(0, SIZE, SIZE);

  constructor() {
    for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) this.world.getTerrain().unsafeSetVertexHeight(x, y, Math.max(1, 8 - Math.floor((y % 15) / 2)));
    for (const row of ROWS) for (let x = 0; x < SIZE; x++) {
      this.world.getMap().setTile(x, row, createTile(x, row, TileType.ROAD));
      if (x % 4 !== 3) for (const [y, frontage] of [[row - 1, 'S'], [row + 1, 'N']] as const) this.build(x, y, frontage);
    }
  }

  private build(x: number, y: number, frontage: Building['frontage']): void {
    this.world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_COMMERCIAL));
    this.world.getMap().getBuildings().addBuilding({ type: 'commercial', footprint: [{ x, y }], anchor: { x, y }, level: 1, density: 0, age: 0, abandoned: false, frontage, structureRect: { x, y, w: 1, h: 1 } });
  }

  at(x: number, y: number): Building {
    return this.world.getMap().getBuildings().getBuildingAt(x, y)!;
  }

  /** Draws rows `from` to `to` of the map and returns how many lots got new walls. */
  draw(from = 0, to = SIZE - 1, direction: Direction = 0, view: DataView = 'none'): number {
    vi.mocked(lotWalls).mockClear();
    const before = this.turn;
    this.turn = new Turn(direction, SIZE, SIZE);
    if (direction !== before.direction) this.tiles.turned(before, this.turn);
    const part = { minX: 0, maxX: SIZE - 1, minY: from, maxY: to };
    this.tiles.render(seenFrom(this.world, this.turn), { terrain: part, buildings: part }, null, false, 1, view);
    return vi.mocked(lotWalls).mock.calls.length;
  }
}

describe('the walls of a hillside', () => {
  it('are drawn once, and not again when the view moves away and back', () => {
    const hill = new Hillside();
    const all = hill.draw();
    expect(all).toBeGreaterThan(100);
    expect(hill.draw()).toBe(0);
    for (const [from, to] of [[10, 29], [20, 29], [0, 12], [0, 29]]) expect(hill.draw(from, to)).toBe(0);
    hill.tiles.destroy();
    expect(hill.buildings.children).toEqual([]);
  });

  it('are drawn for the lots that come into view alone', () => {
    const hill = new Hillside();
    const [first, more] = [hill.draw(0, 9), hill.draw(0, 29)];
    expect(first).toBeGreaterThan(20);
    expect(hill.draw(0, 9)).toBe(0);
    expect(first + more).toBe(new Hillside().draw());
  });

  it('stay when a building on them only grows or is left', () => {
    const hill = new Hillside();
    hill.draw();
    const { id } = hill.at(5, 14);
    Object.assign(hill.at(5, 14), { level: 3, abandoned: true });
    hill.tiles.markBuildingsChanged([id]);
    expect(hill.draw()).toBe(0);
  });

  it('are drawn again only near a lot that comes or goes', () => {
    const hill = new Hillside();
    hill.draw();
    const { id } = hill.at(5, 14);
    hill.world.getMap().getBuildings().removeBuilding(id);
    hill.tiles.markBuildingsChanged([id]);
    hill.tiles.markTilesChanged([{ x: 5, y: 14 }]);
    const near = hill.draw();
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(8);
  });

  it('lie over the colours of a data view, below the shadows of the houses, for as long as there is one', () => {
    const hill = new Hillside();
    hill.draw();
    const greys = () => hill.buildings.children.filter(({ zIndex }) => zIndex < SHADOW_Z);
    expect(greys()).toEqual([]);
    expect(hill.draw(0, SIZE - 1, 0, 'land')).toBe(0);
    const all = greys().length;
    expect(all).toBeGreaterThan(50);
    hill.draw(0, 12, 0, 'land');
    expect(greys().length).toBeLessThan(all);
    hill.draw(0, SIZE - 1, 0, 'land');
    expect(greys()).toHaveLength(all);
    hill.draw();
    expect(greys()).toEqual([]);
  });

  it('are drawn anew when the ground moves or the map is turned', () => {
    const hill = new Hillside();
    const all = hill.draw();
    hill.world.getTerrain().unsafeSetVertexHeight(0, 29, 3);
    expect(hill.draw()).toBe(all);
    expect(hill.draw(0, SIZE - 1, 2)).toBeGreaterThan(100);
  });
});

describe('a floor with lower land behind it', () => {
  const hill = new Hillside();
  hill.draw(0, SIZE - 1, 2);
  const floors = () => [...hill.tiles.floorTargets()];

  it('is found under the pointer by its tile, at the height of its street side', () => {
    // From behind the hill rises towards the eye, so all lots with lower land behind them have such a floor.
    expect(floors().length).toBeGreaterThan(40);
    for (const { tile, silhouette, at } of floors()) {
      const core = new Turn(2, SIZE, SIZE).coreTile(tile);
      const { frontage } = hill.at(core.x, core.y);
      const heightAt = (x: number) => hill.world.getTerrain().getVertexHeight(x, frontage === 'N' ? core.y : core.y + 1);
      const [top, bottom] = (['top', 'bottom'] as const).map((corner) => projectTileCornerScreen(tile, corner, (heightAt(core.x) + heightAt(core.x + 1)) / 2));
      expect(covers({ silhouette, at }, { x: top.x, y: (top.y + bottom.y) / 2 })).toBe(true);
    }
  });

  it('takes the light of the ground on its tile', () => {
    const lit = new Set(floors().map(({ tile }) => `${tile.x},${tile.y}`));
    const asked = new Set<string>();
    hill.tiles.showGroundLight(({ x, y }) => { asked.add(`${x},${y}`); return 0x8080ff; });
    for (const tile of lit) expect(asked).toContain(tile);
  });
});

import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { World } from '@/game/core/World';
import { TileType } from '@/game/core/Tile';
import { NOT_TURNED } from '@/game/render/turn';
import { DiamondTileVisual } from './DiamondTileVisual';
import { mountYardCell, updateYardCell } from './YardVisual';

describe('yard draw order', () => {
  it('stays between its own tile and the next one when the tiles are mounted again later', () => {
    const terrain = new World(4, 4, { regenerate: false }).getTerrain();
    const parent = new Container({ sortableChildren: true });
    const cell = { x: 2, y: 1 };
    const yard = mountYardCell(parent, cell, 'industrial', terrain, NOT_TURNED, true);
    const mountTile = (x: number, y: number) => {
      const renderHeight = terrain.getRenderHeight(x, y);
      return DiamondTileVisual.mount(
        { x, y, type: TileType.ZONE_INDUSTRIAL, level: 1, tileElevation: terrain.getTileElevation(x, y), renderHeight },
        parent,
      );
    };
    const own = mountTile(2, 1);
    const next = mountTile(1, 2); // Nearest key above: same height and diagonal, one row further.

    parent.sortChildren();
    expect(parent.children.map((c) => c.uid)).toEqual([own.uid, yard.uid, next.uid]);
    updateYardCell(yard, cell, 'industrial', terrain, NOT_TURNED, true);
    parent.sortChildren();
    expect(parent.children.map((c) => c.uid)).toEqual([own.uid, yard.uid, next.uid]);
  });
});

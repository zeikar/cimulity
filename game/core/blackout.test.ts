import { describe, expect, it } from 'vitest';
import { executeDrag } from '../engine/CommandDispatcher';
import { Tool } from '../tools/Tool';
import type { BuildingType } from './Building';
import { BRIDGE_PRICE, blackout } from './blackout';
import { TileType, createTile } from './Tile';
import { BRIDGE_COST, ROAD_COST, World } from './World';

/** A flat map built by hand, with a road along row 5 from x = 0 to 19. */
class Town {
  readonly world = new World(20, 12, { regenerate: false });
  private nextId = 1;

  constructor() {
    for (let x = 0; x < 20; x++) this.tile(x, 5, TileType.ROAD);
  }

  tile(x: number, y: number, type: TileType): this {
    this.world.getMap().setTile(x, y, createTile(x, y, type));
    return this;
  }

  cut(...xs: number[]): this {
    for (const x of xs) this.tile(x, 5, TileType.GRASS);
    return this;
  }

  plant(x: number, y: number): this {
    const footprint = [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
    expect(this.world.getStructureMap().addStructure({ type: 'power_plant', anchor: { x, y }, footprint })).not.toBeNull();
    return this;
  }

  park(x: number, y: number): this {
    expect(this.world.getStructureMap().addStructure({ type: 'park', anchor: { x, y }, footprint: [{ x, y }] })).not.toBeNull();
    return this.tile(x, y, TileType.PARK);
  }

  /** Five people pay 150 a month. */
  building(x: number, type: BuildingType = 'residential', abandoned = false): this {
    const at = { x, y: 4 };
    expect(this.world.getMap().getBuildings().addExistingBuilding({
      id: this.nextId++, type, footprint: [at], anchor: at, level: 1, density: 0, age: 0, abandoned, frontage: 'S', structureRect: { ...at, w: 1, h: 1 },
    })).toBe(true);
    return this.tile(x, 4, `zone_${type}` as TileType);
  }

  get blackout() {
    this.world.recomputePower();
    return blackout(this.world);
  }
}

describe('blackout', () => {
  it('is null without buildings, also with a new zone that waits for power, and while every building has it', () => {
    expect(new Town().tile(3, 4, TileType.ZONE_RESIDENTIAL).blackout).toBeNull();
    expect(new Town().plant(0, 6).building(3).building(9, 'commercial').tile(12, 3, TileType.ZONE_INDUSTRIAL).blackout).toBeNull();
  });

  it('names a missing plant, and no place', () => {
    expect(new Town().building(3).building(9, 'commercial').blackout).toEqual({ dark: 2, total: 2, homesDark: true, lostTax: 150, cause: 'plant', at: null, to: null });
  });

  it('counts the lost tax at the rate in force, not at the one chosen', () => {
    const town = new Town().building(3).building(9, 'commercial');
    town.world.setTaxRates('low', 'high');
    expect(town.blackout!.lostTax).toBe(120);
    town.world.setTaxRates('high', 'low');
    expect(town.blackout!.lostTax).toBe(180);
  });

  it('names a plant that no road touches, and shows it', () => {
    expect(new Town().plant(4, 8).building(3).blackout).toMatchObject({ dark: 1, cause: 'plant-road', at: { x: 4, y: 8 }, to: null });
  });

  it('names roads that do not meet, and shows the end of the power line', () => {
    const town = new Town().plant(0, 6).building(3).building(15).building(11).building(18, 'commercial');
    expect(town.cut(8).blackout).toEqual({ dark: 3, total: 4, homesDark: false, lostTax: 225, cause: 'join', at: { x: 7, y: 5 }, to: { x: 9, y: 5 } });
    expect(town.cut(6, 7, 9).blackout).toMatchObject({ dark: 3, cause: 'join', at: { x: 5, y: 5 }, to: { x: 10, y: 5 } });
    // Dark roads without buildings need no power, and a second cut further away waits for the first.
    expect(town.cut(13).tile(5, 7, TileType.ROAD).blackout).toMatchObject({ dark: 3, cause: 'join', at: { x: 5, y: 5 } });
  });

  it('shows both ends of the way round where the cut was zoned over', () => {
    const town = new Town().plant(0, 6).building(11).building(13).building(15).cut(8);
    for (let y = 6; y < 12; y++) town.tile(2, y, TileType.ROAD);
    expect(town.blackout).toMatchObject({ at: { x: 7, y: 5 }, to: { x: 9, y: 5 } });
    town.tile(8, 5, TileType.ZONE_RESIDENTIAL);
    for (let x = 3; x <= 10; x++) for (const y of [2, 3, 4, 6, 7, 8]) town.tile(x, y, TileType.ZONE_RESIDENTIAL);
    const { at, to } = town.blackout!;
    expect([at, to]).toEqual([{ x: 2, y: 9 }, { x: 11, y: 5 }]);
    // Built as shown, it brings the power back.
    executeDrag(Tool.ROAD, to!, { x: 11, y: 9 }, town.world);
    executeDrag(Tool.ROAD, { x: 11, y: 9 }, at!, town.world);
    expect(town.blackout).toBeNull();
  });

  it.each<[string, (town: Town, x: number) => unknown]>([
    ['parks', (town, x) => town.park(x, 6)],
    ['zoned land', (town, x) => town.tile(x, 6, TileType.ZONE_RESIDENTIAL)],
  ])('shows a nearer road with power, but not across %s', (_, block) => {
    const town = new Town().plant(0, 6).building(11).cut(6, 7, 8).tile(3, 6, TileType.ROAD);
    for (let x = 3; x < 20; x++) town.tile(x, 7, TileType.ROAD);
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 11, y: 7 } });
    for (let x = 4; x < 20; x++) block(town, x);
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 5, y: 5 } });
  });

  it('shows the shortest repair also across uneven slopes, where a road shapes its own ground', () => {
    const town = new Town().plant(0, 6).building(11).cut(6, 7, 8).tile(3, 6, TileType.ROAD);
    for (let x = 3; x < 20; x++) town.tile(x, 8, TileType.ROAD);
    town.tile(3, 7, TileType.ROAD);
    for (let x = 4; x < 20; x++) town.world.getTerrain().unsafeSetVertexHeight(x + 1, 7, 1 + (x % 2));
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 11, y: 8 } });
    // As it says: this road is accepted, and the power is back.
    expect(executeDrag(Tool.ROAD, { x: 11, y: 8 }, { x: 11, y: 5 }, town.world).changedTiles.length).toBeGreaterThan(0);
    expect(town.blackout).toBeNull();
  });

  it('shows a bridge only where no road on land is cheaper', () => {
    expect(BRIDGE_PRICE).toBe(BRIDGE_COST / ROAD_COST);
    const town = new Town().plant(0, 6).building(11).cut(6, 7, 8).tile(3, 6, TileType.ROAD);
    for (let x = 3; x < 20; x++) town.tile(x, 8, TileType.ROAD);
    town.tile(3, 7, TileType.ROAD);
    for (let x = 4; x < 20; x++) town.world.getTerrain().unsafeSetVertexHeight(x + 1, 7, 0);
    // Two tiles of water below the street, three of land along it.
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 5, y: 5 }, to: { x: 9, y: 5 } });
    for (let y = 0; y <= 5; y++) town.park(7, y);
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 11, y: 8 }, to: { x: 11, y: 5 } });
    expect(executeDrag(Tool.ROAD, { x: 11, y: 8 }, { x: 11, y: 5 }, town.world).changedTiles).toHaveLength(2);
    expect(town.blackout).toBeNull();
  });

  it('counts only new road: one that stands is no way, however long, with or without buildings', () => {
    const town = new Town().plant(1, 6).building(18).cut(6, 14);
    for (let y = 6; y < 9; y++) town.tile(0, y, TileType.ROAD);
    for (let x = 0; x < 20; x++) town.tile(x, 9, TileType.ROAD);
    expect(town.blackout).toMatchObject({ dark: 1, cause: 'join', at: { x: 5, y: 5 } });
  });

  it('shows the building nearest to the plant whose road is dark when no road can close the gap', () => {
    const town = new Town().plant(0, 6).building(3).building(9).building(15).building(11).cut(8, 9);
    for (let y = 0; y < 12; y++) town.park(8, y);
    expect(town.blackout).toMatchObject({ dark: 3, cause: 'join', at: { x: 11, y: 4 }, to: null });
  });

  it('names the road in front of a building that lost it', () => {
    expect(new Town().plant(0, 6).building(3).building(11).cut(11).blackout).toMatchObject({ dark: 1, total: 2, cause: 'road', at: { x: 11, y: 4 } });
    // Joining the road that others still have comes first, also when the cut tile was the only road of the nearest one.
    expect(new Town().plant(0, 6).building(9).building(11).cut(8, 11).blackout).toMatchObject({ dark: 2, cause: 'join', at: { x: 7, y: 5 } });
    expect(new Town().plant(0, 6).building(8).building(11).building(12).cut(8).blackout).toMatchObject({ dark: 3, cause: 'join', at: { x: 7, y: 5 } });
  });

  it('measures from the nearest of several plants, and one with a road is enough', () => {
    const town = new Town().plant(0, 6).building(5).building(12).cut(5, 12);
    expect(town.blackout).toMatchObject({ dark: 2, cause: 'road', at: { x: 5, y: 4 } });
    expect(town.plant(12, 8).blackout).toMatchObject({ dark: 2, cause: 'road', at: { x: 12, y: 4 } });
  });

  it('knows that all homes are dark while a shop has power, and counts empty homes as homes without tax', () => {
    const town = new Town().plant(0, 6).building(3, 'commercial').building(11).cut(8);
    expect(town.blackout).toMatchObject({ dark: 1, total: 2, homesDark: true });
    expect(town.building(4).blackout).toMatchObject({ dark: 1, total: 3, homesDark: false });
    expect(new Town().building(3, 'residential', true).building(4, 'commercial', true).blackout).toMatchObject({ dark: 2, total: 2, homesDark: true, lostTax: 0 });
  });
});

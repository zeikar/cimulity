import { TileType } from './Tile';
import { isCanonicalFootprintRect, isFrontage, isStructureRectInLot, lotBboxOf, streetCorner } from './buildingFootprint';
import type { Rect, Frontage } from './buildingFootprint';

export type BuildingType = 'residential' | 'commercial' | 'industrial';

export function isBuildingType(s: string): s is BuildingType {
  return s === 'residential' || s === 'commercial' || s === 'industrial';
}

export type Building = {
  id: number;
  type: BuildingType;
  footprint: ReadonlyArray<{ x: number; y: number }>;
  anchor: { x: number; y: number };
  level: number;
  density: 0 | 1 | 2;
  age: number;
  abandoned: boolean;
  frontage: Frontage;
  structureRect: Rect;
};

/** Shops and offices at High density. How they are drawn, what the panels say, who can join into a giant and what the Sky Tower asks for all follow this rule. */
export function isSkyscraper({ type, density }: Pick<Building, 'type' | 'density'>): boolean {
  return type === 'commercial' && density === 2;
}

/** The tile at which services, land value and the reach of a station count for a building. */
export function doorOf({ structureRect, frontage }: Pick<Building, 'structureRect' | 'frontage'>): { x: number; y: number } {
  return streetCorner(structureRect, frontage);
}

export function tileTypeFromBuildingType(t: BuildingType): TileType {
  switch (t) {
    case 'residential':
      return TileType.ZONE_RESIDENTIAL;
    case 'commercial':
      return TileType.ZONE_COMMERCIAL;
    case 'industrial':
      return TileType.ZONE_INDUSTRIAL;
  }
}

export class BuildingMap {
  private readonly width: number;
  private readonly height: number;
  private buildings: Map<number, Building>;
  private tileOwner: Int32Array;
  private nextId: number;
  private changes = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buildings = new Map();
    this.tileOwner = new Int32Array(width * height).fill(-1);
    this.nextId = 0;
  }

  /** Rises when a building comes or goes or gets another lot, but not when one grows where it stands or is abandoned. */
  get revision(): number {
    return this.changes;
  }

  private isInBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  private validateFootprint(
    footprint: ReadonlyArray<{ x: number; y: number }>,
    anchor: { x: number; y: number },
  ): boolean {
    // Non-empty
    if (footprint.length === 0) return false;

    // Every cell must be a finite integer and in-bounds
    for (const c of footprint) {
      if (
        !Number.isInteger(c.x) ||
        !Number.isInteger(c.y) ||
        !Number.isFinite(c.x) ||
        !Number.isFinite(c.y)
      ) {
        return false;
      }
      if (!this.isInBounds(c.x, c.y)) return false;
    }

    // No duplicate cells within footprint
    const indices = footprint.map((c) => c.y * this.width + c.x);
    if (new Set(indices).size !== footprint.length) return false;

    // Anchor must be one of the footprint cells
    const anchorInFootprint = footprint.some(
      (c) => c.x === anchor.x && c.y === anchor.y,
    );
    if (!anchorInFootprint) return false;

    // Footprint must be a canonical NW-anchored rectangle, W and H in {1..4}.
    if (!isCanonicalFootprintRect(footprint, anchor)) return false;

    return true;
  }

  private hasOverlap(footprint: ReadonlyArray<{ x: number; y: number }>): boolean {
    for (const c of footprint) {
      if (this.tileOwner[c.y * this.width + c.x] !== -1) return true;
    }
    return false;
  }

  addBuilding(b: Omit<Building, 'id'>): Building | null {
    if (!isFrontage(b.frontage)) return null;
    if (!this.validateFootprint(b.footprint, b.anchor)) return null;
    if (!isStructureRectInLot(b.structureRect, lotBboxOf(b.footprint), b.frontage)) return null;
    if (this.hasOverlap(b.footprint)) return null;

    const id = this.nextId++;
    const building: Building = { ...b, id };
    for (const c of b.footprint) {
      this.tileOwner[c.y * this.width + c.x] = id;
    }
    this.buildings.set(id, building);
    this.changes++;
    return building;
  }

  addExistingBuilding(b: Building): boolean {
    if (
      !Number.isInteger(b.id) ||
      !Number.isFinite(b.id) ||
      b.id < 0
    ) {
      return false;
    }
    if (!isFrontage(b.frontage)) return false;
    if (this.buildings.has(b.id)) return false;
    if (!this.validateFootprint(b.footprint, b.anchor)) return false;
    if (!isStructureRectInLot(b.structureRect, lotBboxOf(b.footprint), b.frontage)) return false;
    if (this.hasOverlap(b.footprint)) return false;

    for (const c of b.footprint) {
      this.tileOwner[c.y * this.width + c.x] = b.id;
    }
    this.buildings.set(b.id, b);
    this.changes++;
    this.nextId = Math.max(this.nextId, b.id + 1);
    return true;
  }

  removeBuilding(id: number): boolean {
    const b = this.buildings.get(id);
    if (b === undefined) return false;
    for (const c of b.footprint) {
      this.tileOwner[c.y * this.width + c.x] = -1;
    }
    this.buildings.delete(id);
    this.changes++;
    return true;
  }

  /** Gives a standing building another lot. The caller sees to it that the lot is free and holds the building. */
  setLot(building: Building, lot: Rect): void {
    for (const c of building.footprint) this.tileOwner[c.y * this.width + c.x] = -1;
    const footprint: { x: number; y: number }[] = [];
    for (let y = lot.y; y < lot.y + lot.h; y++) for (let x = lot.x; x < lot.x + lot.w; x++) footprint.push({ x, y });
    building.footprint = footprint;
    building.anchor = { x: lot.x, y: lot.y };
    for (const c of footprint) this.tileOwner[c.y * this.width + c.x] = building.id;
    this.changes++;
  }

  getBuildingAt(x: number, y: number): Building | null {
    if (!this.isInBounds(x, y)) return null;
    const id = this.tileOwner[y * this.width + x];
    if (id === -1) return null;
    return this.buildings.get(id) ?? null;
  }

  getBuilding(id: number): Building | null {
    return this.buildings.get(id) ?? null;
  }

  iterBuildings(): IterableIterator<Building> {
    return this.buildings.values();
  }

  getAllBuildings(): ReadonlyArray<Building> {
    return Array.from(this.buildings.values());
  }

  setNextIdFloor(id: number): void {
    if (!Number.isInteger(id) || !Number.isFinite(id) || id < 0) return;
    this.nextId = Math.max(this.nextId, id + 1);
  }

  clear(): void {
    this.buildings.clear();
    this.changes++;
    this.tileOwner.fill(-1);
    this.nextId = 0;
  }
}

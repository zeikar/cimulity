/**
 * The city as the renderers read it: in the tiles of the picture, and read-only.
 *
 * Seen from the side it opens on, that is the `World` itself. Turned, it is a `TurnedCity`, which keeps nothing of the
 * city: every read asks core. So a change needs no word to it, and nothing can be out of date.
 *
 * What must not change by a turn still comes from core: the look of a building, the trees, the way of the cars, the
 * order of a railway line, and everything a view says of a building.
 */

import type { Building } from '../core/Building';
import type { GameMap } from '../core/Map';
import { padOfBuilding } from '../core/lotGround';
import { structureFootprintSize, type Structure, type StructureMap } from '../core/StructureMap';
import { roadHeight, type Terrain } from '../core/Terrain';
import { TileType, type Tile } from '../core/Tile';
import type { TileLayer } from '../core/TileLayer';
import type { World } from '../core/World';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { screenToTileWithTerrain } from './IsoTransform';
import { NOT_TURNED, Turn } from './turn';

export type TerrainView = Pick<Terrain,
  'getWidth' | 'getHeight' | 'getVertexHeight' | 'getTileCornerHeights' | 'getTileElevation' | 'getRenderHeight' | 'isFlatTile' | 'isCoplanarTile'>;

/** `frontage` is the side in core, whatever the direction: only what follows from the place of the door there asks for it. */
export type BuildingView = Readonly<Omit<Building, 'age' | 'anchor'>>;

export interface BuildingsView {
  getBuilding(id: number): BuildingView | null;
  getBuildingAt(x: number, y: number): BuildingView | null;
  iterBuildings(): Iterable<BuildingView>;
}

export interface MapView extends Pick<GameMap, 'getWidth' | 'getHeight'> {
  /** Without its place, which would be the one in core. */
  getTile(x: number, y: number): Pick<Tile, 'type'> | null;
  getBuildings(): BuildingsView;
}

export interface CityView extends Pick<World, 'isWater' | 'getMilestone' | 'getLaborMarket' | 'recomputeLandValueIfDirty'> {
  /** Another number for another direction too, so whoever draws the ground again by it needs to know of nothing else. */
  getTerrainRevision(): number;
  getTerrain(): TerrainView;
  getMap(): MapView;
  getStructureMap(): Pick<StructureMap, 'getStructure' | 'getStructureAt' | 'iterStructures'>;
  getRails(): Pick<TileLayer, 'has'>;
  getBusStops(): Pick<TileLayer, 'has'>;
  getEntrances(): Pick<TileLayer, 'has'>;
  getPowerMap(): { isPowered(x: number, y: number): boolean };
  getWaterMap(): { isWatered(x: number, y: number): boolean };
  getTrafficMap(): { getCongestion(x: number, y: number): number };
  getLandValue(): { getValue(x: number, y: number): number };
  /** Absent in the city itself. */
  readonly turned?: { readonly core: World; readonly turn: Turn };
}

export const coreOf = (city: CityView): World => city.turned?.core ?? (city as World);
export const turnOf = (city: CityView): Turn => city.turned?.turn ?? unturned((city as World).getOrigin());

/** By origin, because every frame asks again. */
const unturnedBy = new WeakMap<Readonly<TileCoord>, Turn>();
function unturned(origin: Readonly<TileCoord>): Turn {
  if (origin.x === 0 && origin.y === 0) return NOT_TURNED;
  let turn = unturnedBy.get(origin);
  if (turn === undefined) unturnedBy.set(origin, (turn = new Turn(0, 0, 0, origin)));
  return turn;
}

export function seenFrom(core: World, turn: Turn): CityView {
  return turn.direction === 0 ? core : new TurnedCity(core, turn);
}

/** By lot, because a frame asks hundreds of times. */
const pads = new WeakMap<Building['footprint'], { revision: number; frontage: Building['frontage']; pad: number }>();

/** Height of the level floor of a building of core. */
export function padOf(core: World, building: Building): number {
  const [revision, { footprint, frontage }] = [core.getTerrainRevision(), building];
  const known = pads.get(footprint);
  if (known?.revision === revision && known.frontage === frontage) return known.pad;
  const pad = padOfBuilding(building, (vx, vy) => core.getTerrain().getVertexHeight(vx, vy));
  pads.set(footprint, { revision, frontage, pad });
  return pad;
}

/** Of the lot on a tile of the picture, null where none is. */
export function padAt(city: CityView, x: number, y: number): number | null {
  const core = coreOf(city);
  const at = city.turned ? city.turned.turn.coreTile({ x, y }) : { x, y };
  const building = core.getMap().getBuildings().getBuildingAt(at.x, at.y);
  return building && padOf(core, building);
}

/** The ground as one builds, drives, walks and points at it: where a road crosses water, its bridge, and on a lot its level floor. */
export function surfaceOf(city: CityView): TerrainView {
  const terrain = city.getTerrain();
  const over = (x: number, y: number, height: number) => (city.getMap().getTile(x, y)?.type === TileType.ROAD ? roadHeight(height) : padAt(city, x, y) ?? height);
  return Object.assign(Object.create(terrain) as TerrainView, {
    getTileCornerHeights(x: number, y: number) {
      const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(x, y);
      return { topH: over(x, y, topH), rightH: over(x, y, rightH), bottomH: over(x, y, bottomH), leftH: over(x, y, leftH) };
    },
    getTileElevation: (x: number, y: number) => over(x, y, terrain.getTileElevation(x, y)),
    getRenderHeight: (x: number, y: number) => over(x, y, terrain.getRenderHeight(x, y)),
  });
}

/** Tile of core whose ground is drawn at `point` in world px, or null beyond the edge of the map. */
export function groundAt(point: ScreenCoord, city: CityView): TileCoord | null {
  const map = city.getMap();
  const tile = screenToTileWithTerrain(point, surfaceOf(city), map.getWidth(), map.getHeight(), (x, y) => map.getBuildings().getBuildingAt(x, y) !== null);
  return map.getTile(tile.x, tile.y) && turnOf(city).coreTile(tile);
}

class TurnedTerrain implements TerrainView {
  constructor(private readonly core: World, private readonly turn: Turn) {}

  getWidth(): number {
    return this.turn.width;
  }

  getHeight(): number {
    return this.turn.height;
  }

  getVertexHeight(vx: number, vy: number): number {
    const { x, y } = this.turn.corePoint({ x: vx, y: vy });
    return this.core.getTerrain().getVertexHeight(x, y);
  }

  getTileCornerHeights(x: number, y: number): ReturnType<Terrain['getTileCornerHeights']> {
    const { topH, rightH, bottomH, leftH } = this.core.getTerrain().getTileCornerHeights(this.turn.coreX(x, y), this.turn.coreY(x, y));
    switch (this.turn.direction) {
      case 1: return { topH: leftH, rightH: topH, bottomH: rightH, leftH: bottomH };
      case 2: return { topH: bottomH, rightH: leftH, bottomH: topH, leftH: rightH };
      default: return { topH: rightH, rightH: bottomH, bottomH: leftH, leftH: topH };
    }
  }

  getTileElevation(x: number, y: number): number {
    return this.core.getTerrain().getTileElevation(this.turn.coreX(x, y), this.turn.coreY(x, y));
  }

  getRenderHeight(x: number, y: number): number {
    return this.core.getTerrain().getRenderHeight(this.turn.coreX(x, y), this.turn.coreY(x, y));
  }

  isFlatTile(x: number, y: number, isWater: (x: number, y: number) => boolean): boolean {
    return this.core.getTerrain().isFlatTile(this.turn.coreX(x, y), this.turn.coreY(x, y), () => isWater(x, y));
  }

  isCoplanarTile(x: number, y: number, isWater: (x: number, y: number) => boolean): boolean {
    return this.core.getTerrain().isCoplanarTile(this.turn.coreX(x, y), this.turn.coreY(x, y), () => isWater(x, y));
  }
}

/** Core gives a building another `structureRect` when it grows and another `footprint` with another lot, and changes its other fields in place. */
class TurnedBuilding implements BuildingView {
  readonly id: number;
  private coreRect: Building['structureRect'] | null = null;
  private coreFootprint: Building['footprint'] | null = null;
  private rect!: Building['structureRect'];
  private cells!: Building['footprint'];

  constructor(private readonly core: Building, private readonly turn: Turn) {
    this.id = core.id;
  }

  get type() { return this.core.type; }
  get level() { return this.core.level; }
  get density() { return this.core.density; }
  get abandoned() { return this.core.abandoned; }
  get frontage() { return this.core.frontage; }

  get structureRect() {
    if (this.coreRect !== this.core.structureRect) {
      this.coreRect = this.core.structureRect;
      this.rect = this.turn.rect(this.coreRect);
    }
    return this.rect;
  }

  get footprint() {
    if (this.coreFootprint !== this.core.footprint) {
      this.coreFootprint = this.core.footprint;
      this.cells = this.coreFootprint.map((cell) => this.turn.tile(cell));
    }
    return this.cells;
  }
}

class TurnedCity implements CityView {
  readonly turned: { readonly core: World; readonly turn: Turn };
  private readonly terrain: TerrainView;
  private readonly map: MapView;
  private readonly structures: ReturnType<CityView['getStructureMap']>;
  private readonly buildings = new WeakMap<Building, TurnedBuilding>();
  private readonly structureViews = new WeakMap<Structure, Structure>();

  constructor(private readonly core: World, private readonly turn: Turn) {
    this.turned = { core, turn };
    this.terrain = new TurnedTerrain(core, turn);
    const buildings: BuildingsView = {
      getBuilding: (id) => this.building(core.getMap().getBuildings().getBuilding(id)),
      getBuildingAt: (x, y) => this.building(core.getMap().getBuildings().getBuildingAt(turn.coreX(x, y), turn.coreY(x, y))),
      iterBuildings: () => Array.from(core.getMap().getBuildings().iterBuildings(), (building) => this.building(building)!),
    };
    this.map = {
      getWidth: () => turn.width,
      getHeight: () => turn.height,
      getTile: (x, y) => core.getMap().getTile(turn.coreX(x, y), turn.coreY(x, y)),
      getBuildings: () => buildings,
    };
    this.structures = {
      getStructure: (id) => this.structure(core.getStructureMap().getStructure(id)),
      getStructureAt: (x, y) => this.structure(core.getStructureMap().getStructureAt(turn.coreX(x, y), turn.coreY(x, y))),
      iterStructures: () => Array.from(core.getStructureMap().iterStructures(), (structure) => this.structure(structure)!),
    };
  }

  private building(building: Building | null): TurnedBuilding | null {
    if (building === null) return null;
    let view = this.buildings.get(building);
    if (view === undefined) this.buildings.set(building, (view = new TurnedBuilding(building, this.turn)));
    return view;
  }

  /** A structure never changes. Its anchor is its first tile, also here. */
  private structure(structure: Structure | null): Structure | null {
    if (structure === null) return null;
    let view = this.structureViews.get(structure);
    if (view === undefined) {
      const { x, y } = this.turn.rect({ ...structure.anchor, ...structureFootprintSize(structure.type) });
      view = { ...structure, anchor: { x, y }, footprint: structure.footprint.map((cell) => this.turn.tile(cell)) };
      this.structureViews.set(structure, view);
    }
    return view;
  }

  getTerrainRevision(): number {
    return this.core.getTerrainRevision() + this.turn.direction / 4;
  }

  getTerrain(): TerrainView {
    return this.terrain;
  }

  getMap(): MapView {
    return this.map;
  }

  getStructureMap(): ReturnType<CityView['getStructureMap']> {
    return this.structures;
  }

  isWater(x: number, y: number): boolean {
    return this.core.isWater(this.turn.coreX(x, y), this.turn.coreY(x, y));
  }

  /** `read` of core, asked for a tile of the picture. */
  private at<T>(read: (x: number, y: number) => T): (x: number, y: number) => T {
    return (x, y) => read(this.turn.coreX(x, y), this.turn.coreY(x, y));
  }

  private readonly rails = { has: this.at((x, y) => this.core.getRails().has(x, y)) };
  private readonly busStops = { has: this.at((x, y) => this.core.getBusStops().has(x, y)) };
  private readonly entrances = { has: this.at((x, y) => this.core.getEntrances().has(x, y)) };
  private readonly power = { isPowered: this.at((x, y) => this.core.getPowerMap().isPowered(x, y)) };
  private readonly water = { isWatered: this.at((x, y) => this.core.getWaterMap().isWatered(x, y)) };
  private readonly traffic = { getCongestion: this.at((x, y) => this.core.getTrafficMap().getCongestion(x, y)) };
  private readonly landValue = { getValue: this.at((x, y) => this.core.getLandValue().getValue(x, y)) };

  getRails() { return this.rails; }
  getBusStops() { return this.busStops; }
  getEntrances() { return this.entrances; }
  getPowerMap() { return this.power; }
  getWaterMap() { return this.water; }
  getTrafficMap() { return this.traffic; }
  getLandValue() { return this.landValue; }

  getMilestone(): number {
    return this.core.getMilestone();
  }

  getLaborMarket(): ReturnType<World['getLaborMarket']> {
    return this.core.getLaborMarket();
  }

  recomputeLandValueIfDirty(): void {
    this.core.recomputeLandValueIfDirty();
  }
}

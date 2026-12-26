/**
 * Tile rendering system — per-tile DisplayObject lifecycle via VisualRegistry.
 *
 * Two parallel lifecycle maps:
 *   - `tiles` (terrain)  keyed by tileIndex  (y * width + x)
 *   - `buildingById`     keyed by building id
 *
 * Terrain visual is NOT unmounted when a building is created on that tile —
 * both layers coexist. As the building levels up, its graphics context is swapped
 * in place via update().
 *
 * When render() receives visibleBounds, only tiles inside visibleBounds.terrain
 * and buildings inside visibleBounds.buildings are kept mounted. Without
 * visibleBounds, mounts every in-bounds tile (fallback).
 *
 * What a frame draws:
 *   - the view changed: only what came into view; what left is unmounted.
 *   - tiles or buildings were marked as changed: those, the roads near them, and the
 *     buildings that gained or lost power, wherever they stand.
 *   - markDirty() or a terrain edit: everything in view.
 */

import { Container, Graphics } from 'pixi.js';
import { GroundDetails } from './GroundDetails';
import { YardFurniture } from './YardFurniture';
import { mountYardCell, updateYardCell } from './visuals/polygon/YardVisual';
import { VisualRegistry } from './visuals/visualRegistry';
import { DiamondTileVisual } from './visuals/polygon/DiamondTileVisual';
import { ZoneBuildingVisual } from './visuals/polygon/ZoneBuildingVisual';
import { coreOf, surfaceOf, turnOf, type BuildingView, type CityView, type TerrainView } from './cityView';
import type { DataView } from './dataView';
import { DepthOrder } from './depthOrder';
import type { Drawn } from './BuildingOutline';
import type { FadeTarget } from './seeThrough';
import { Construction, groundMiddle, type Resize, type Site } from './life/construction';
import { bridgeSpans, type BridgeSpan } from '../core/bridgeSpans';
import { isBuildingPowered } from '../core/PowerMap';
import { TileType, isZoneType } from '../core/Tile';
import type { BuildingType } from '../core/Building';
import { contains, lotBboxOf, type Rect } from '../core/buildingFootprint';
import type { GameMap } from '../core/Map';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import type { BuildingVisual } from './visuals/TileVisual';
import { isDevelopedLand, type Front } from './visuals/polygon/roadDrawing';
import { hasSlopeMark } from './visuals/polygon/zoneMarks';
import type { VisibleTileBounds } from './viewportCulling';
import { boundsKey, iterateVisibleTiles, isBuildingVisible, isTileVisible } from './viewportCulling';
import { endlessHeights, tileCornerHeights } from './terrain/tileCornerHeights';
import { streetOf, type Street } from './streetSides';
import type { Turn } from './turn';

/** What a tile of core shows to a street beside it. */
export function frontAt(map: GameMap, { x, y }: TileCoord): Front | null {
  const type = map.getTile(x, y)?.type;
  if (type === undefined) return null;
  if (type === TileType.WATER_TOWER) return 'home';
  // The others need their way out for engines and lorries, a station for its crowd, and a park has hedges of its own.
  if (type === TileType.POLICE_STATION || type === TileType.HOSPITAL || type === TileType.SCHOOL) return 'open';
  const building = isZoneType(type) ? map.getBuildings().getBuildingAt(x, y) : null;
  if (building === null || building.abandoned || building.type === 'industrial') return null;
  if (building.type === 'commercial') return contains(building.structureRect, { x, y }) ? 'shop' : null;
  // The door of a tower is in the middle of it, wherever two tiles meet.
  return !contains(building.structureRect, { x, y }) ? 'home' : building.density === 2 && building.structureRect.w * building.structureRect.h > 1 ? 'open' : 'door';
}

/** Does the mark for zoned ground too uneven to build on lie on this tile? In core. */
export function slopeMarkAt(core: World, { x, y }: TileCoord): boolean {
  const [map, terrain] = [core.getMap(), core.getTerrain()];
  const type = map.getTile(x, y)?.type;
  return type !== undefined && isZoneType(type) && hasSlopeMark((dx, dy) => map.getTile(x + dx, y + dy)?.type === type
    && !terrain.isFlatTile(x + dx, y + dy, (wx, wy) => core.isWater(wx, wy)), { x, y });
}

/** All of a building that the ground of its lot and the roads beside it depend on: hedges, doors and flower boxes. */
const groundLook = ({ type, density, abandoned, frontage, structureRect: { x, y, w, h }, footprint }: BuildingView): string => {
  const lot = lotBboxOf(footprint);
  return [type, density, abandoned, frontage, x, y, w, h, lot.x, lot.y, lot.w, lot.h].join();
};

const BUILDING_TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

/**
 * Build the visual registry: terrain visuals per TileType and the single
 * shared ZoneBuildingVisual instance for all building types.
 */
export function buildPixiAppRegistry(): VisualRegistry {
  const registry = new VisualRegistry();
  const allTypes: TileType[] = [
    TileType.DIRT,
    TileType.GRASS,
    TileType.ROAD,
    TileType.ZONE_RESIDENTIAL,
    TileType.ZONE_COMMERCIAL,
    TileType.ZONE_INDUSTRIAL,
    TileType.POWER_PLANT,
    TileType.WATER_TOWER,
    TileType.POLICE_STATION,
    TileType.FIRE_STATION,
    TileType.HOSPITAL,
    TileType.SCHOOL,
    TileType.PARK,
    TileType.CENTRAL_STATION,
    TileType.BOTANICAL_GARDEN,
    TileType.SKY_TOWER,
  ];
  for (const type of allTypes) {
    registry.registerTerrain(type, DiamondTileVisual);
  }

  // One instance for all building types: its cache is keyed by type.
  const zoneBuilding = new ZoneBuildingVisual();
  for (const type of BUILDING_TYPES) {
    registry.registerBuilding(type, zoneBuilding);
  }

  return registry;
}

const buildRegistry = buildPixiAppRegistry;

interface TileEntry {
  type: TileType;
  displayObject: Container;
}

interface BuildingEntry {
  displayObject: Container;
  // Tracked so unmount routes through the visual's lifecycle (cleans up shadow sibling Graphics).
  visual: BuildingVisual;
  /** Drawn with power. */
  powered: boolean;
  /** The walls drawn as fronts. */
  street: Street;
  /** As given to setTint(). */
  tint: number | null;
  /** Where it stands and what it has grown to, so that growth can be told from a loss of power or of tenants. */
  rect: Rect;
  grown: string;
  lot: Rect;
  /** Its groundLook() when it was drawn. */
  ground: string;
  resize: Resize;
}

export class TileRenderer {
  private terrainContainer: Container;
  private buildingContainer: Container;
  private registry: VisualRegistry;
  /** tileIndex → mounted terrain entry */
  private tiles: Map<number, TileEntry> = new Map();
  /** building id → mounted building entry */
  private buildingById: Map<number, BuildingEntry> = new Map();
  /** `${buildingId}:${index in footprint}` → yard Graphics for ALL lot (footprint) cells of a building */
  private yardByKey: Map<string, { gfx: Graphics; type: BuildingType }> = new Map();
  /** Set by markDirty() — redraws everything in view on the next render(). */
  private fullDirty: boolean = true;
  /** Incremental queue populated by markTilesChanged(); drained when fullDirty is false. */
  private pendingTileChanges: { x: number; y: number }[] = [];
  /** Incremental queue populated by markBuildingsChanged(); drained when fullDirty is false. */
  private pendingBuildingChanges: number[] = [];
  /** The last visibleBounds passed to render(); undefined means no-bounds (full-map) mode. */
  private lastBounds: VisibleTileBounds | undefined;
  /** Last observed terrain revision; everything in view is redrawn when it changes. */
  private lastTerrainRev: number = -1;
  private readonly depth = new DepthOrder();
  /** In core. */
  private spans: BridgeSpan[] = [];
  /** Index of every tile of them in the picture. */
  private slimDecks: ReadonlySet<number> = new Set();
  private readonly groundDetails: GroundDetails;
  private readonly yardFurniture: YardFurniture;
  /** Some building has a tint. */
  private tinted = false;
  /** Drawn as low blocks. */
  private low = false;
  /** As drawn: only without a data view do the streets have hedges. */
  private view: DataView = 'none';
  /** Counts the changes of the ground, which most changes of the city are not. */
  private groundRevision = 0;

  constructor(
    terrainContainer: Container,
    buildingContainer: Container,
    registry?: VisualRegistry,
    private readonly construction = new Construction(),
  ) {
    this.terrainContainer = terrainContainer;
    this.buildingContainer = buildingContainer;
    this.registry = registry ?? buildRegistry();
    this.groundDetails = new GroundDetails(terrainContainer);
    this.yardFurniture = new YardFurniture(terrainContainer);
  }

  /** `tintOf`: the colour of each building while a data view is on, or of those that the building in hand reaches; null leaves a building as it is. */
  render(
    world: CityView, visibleBounds?: VisibleTileBounds, tintOf: ((building: BuildingView) => number | null) | null = null, low = false, zoom = 1,
    view: DataView = 'none',
  ): void {
    const map = world.getMap();
    const mapWidth = map.getWidth();

    const viewChanged = boundsKey(visibleBounds?.terrain) !== boundsKey(this.lastBounds?.terrain) || boundsKey(visibleBounds?.buildings) !== boundsKey(this.lastBounds?.buildings);
    const currentRev = world.getTerrainRevision();
    const redrawAll = this.fullDirty || currentRev !== this.lastTerrainRev;
    this.lastTerrainRev = currentRev;
    const lookChanged = low !== this.low;
    if (lookChanged) {
      this.low = low;
      for (const type of BUILDING_TYPES) this.registry.getBuilding(type).low = low;
    }
    const greenChanged = (view === 'none') !== (this.view === 'none');
    this.view = view;
    const cityChanged = redrawAll || this.pendingTileChanges.length > 0 || this.pendingBuildingChanges.length > 0;
    if (cityChanged) this.depth.update(world);
    const recut = redrawAll || this.pendingTileChanges.length > 0 ? this.updateSpans(world) : [];

    // Changes first, in the view of the last frame: what is built or pulled down there must be seen, also if the view moves now.
    if (redrawAll) {
      this.groundRevision++;
      this.fullDirty = false;
      this.pendingTileChanges = [];
      this.pendingBuildingChanges = [];
    } else {
      // ---- Incremental tile pass ----
      if (this.pendingTileChanges.length > 0) {
        // One tile more makes another kind of a bridge, from end to end.
        const stale = new Set<number>(recut);
        for (const { x, y } of this.pendingTileChanges) {
          const index = y * mapWidth + x;
          // Growth changes the level of its tiles, on which nothing beside them depends. Out of view nobody knows what was there.
          if (this.tiles.has(index) && this.tiles.get(index)!.type === map.getTile(x, y)?.type) {
            stale.add(index);
            continue;
          }
          this.groundRevision++;
          for (const near of iterateVisibleTiles({ minX: x - 3, maxX: x + 4, minY: y - 3, maxY: y + 4 })) {
            // A road is drawn by what lies around it and around the next roads, for its pavement; a zone has a line where it ends.
            const type = map.getTile(near.x, near.y)?.type;
            const far = Math.max(Math.abs(near.x - x), Math.abs(near.y - y));
            if (far === 0 || type === TileType.ROAD || (far === 1 && type !== undefined && isZoneType(type))) stale.add(near.y * mapWidth + near.x);
          }
        }
        this.syncStale(stale, world);
        this.pendingTileChanges = [];
      }

      // ---- Incremental building pass ----
      if (this.pendingBuildingChanges.length > 0) {
        const buildings = map.getBuildings();
        /** Those that grew, by id, with what stood there before. */
        const grown = new Map<number, Site[]>();
        const gone: Site[] = [];
        /** Their lots, which show the sign of the zone only while they are empty, and roads beside them, which have a green edge or none. */
        const stale = new Set<number>();
        const addGround = (lot: Rect) => {
          for (const near of iterateVisibleTiles({ minX: lot.x - 1, maxX: lot.x + lot.w + 1, minY: lot.y - 1, maxY: lot.y + lot.h + 1 })) {
            const type = map.getTile(near.x, near.y)?.type;
            if (type === TileType.ROAD || (type !== undefined && isZoneType(type) && contains(lot, near))) stale.add(near.y * mapWidth + near.x);
          }
        };
        for (const id of this.pendingBuildingChanges) {
          const building = buildings.getBuilding(id);
          const entry = this.buildingById.get(id);
          if (!entry || building === null || entry.ground !== groundLook(building)) {
            if (entry) addGround(entry.lot);
            if (building !== null) addGround(lotBboxOf(building.footprint));
          }
          if (building !== null && (!this.lastBounds || isBuildingVisible(building.footprint, this.lastBounds.buildings))) {
            const before = entry && { grown: entry.grown, site: this.oldSiteOf(entry) };
            this.syncBuilding(building, world);
            if (this.buildingById.get(id)!.grown !== before?.grown) grown.set(id, before ? [before.site] : []);
          } else if (entry) {
            if (building === null) gone.push(this.oldSiteOf(entry));
            this.unmountBuilding(id, entry);
          }
        }
        this.pendingBuildingChanges = [];
        this.syncStale(stale, world);
        for (const site of gone) {
          // Two that merged stand on until the new one rises from their height.
          const heir = buildings.getBuildingAt(site.rect.x, site.rect.y);
          const before = heir === null ? undefined : grown.get(heir.id);
          if (before === undefined) this.construction.demolish(site);
          else before.push(site);
        }
        this.construction.build([...grown].map(([id, before]) => {
          const entry = this.buildingById.get(id)!;
          return { site: this.siteOf(entry), before, resize: entry.resize };
        }));
      }
    }

    if (greenChanged && !redrawAll) this.syncStale([...this.tiles].flatMap(([index, { type }]) => (type === TileType.ROAD ? [index] : [])), world);

    if (redrawAll || viewChanged) {
      // ---- Terrain ----
      const bounds = visibleBounds?.terrain ?? { minX: 0, maxX: mapWidth, minY: 0, maxY: map.getHeight() };
      for (const { x, y } of iterateVisibleTiles(bounds)) {
        const index = y * mapWidth + x;
        if (!redrawAll && this.tiles.has(index)) continue;
        const tile = map.getTile(x, y);
        if (!tile) continue;
        this.syncTile(index, x, y, tile.type, tile.level, world);
      }
      for (const [idx, entry] of this.tiles) {
        if (!isTileVisible({ x: idx % mapWidth, y: Math.floor(idx / mapWidth) }, bounds)) this.unmountTile(idx, entry);
      }

      // ---- Buildings — single visibleIds set ----
      const visibleIds = new Set<number>();
      for (const b of map.getBuildings().iterBuildings()) {
        if (visibleBounds && !isBuildingVisible(b.footprint, visibleBounds.buildings)) continue;
        visibleIds.add(b.id);
        if (redrawAll || !this.buildingById.has(b.id)) this.syncBuilding(b, world);
      }
      for (const [id, entry] of this.buildingById) {
        if (!visibleIds.has(id)) this.unmountBuilding(id, entry);
      }
    }

    // One new building can move the rank of every other, and one cut road can take the power of a
    // whole district, so all of them are looked at. A road that comes or goes beside one makes a wall a front or a side.
    if (cityChanged || viewChanged || lookChanged) {
      for (const [id, { displayObject, powered, street }] of this.buildingById) {
        const building = map.getBuildings().getBuilding(id);
        if (building === null) continue;
        displayObject.zIndex = this.depth.zIndexAt(building.structureRect.x, building.structureRect.y);
        const isStale = isBuildingPowered(building, world.getPowerMap()) !== powered || streetOf(world, building.structureRect, building.frontage) !== street;
        if (lookChanged || isStale) this.syncBuilding(building, world);
      }
    }

    if (tintOf !== null || this.tinted) {
      for (const [id, entry] of this.buildingById) {
        const building = map.getBuildings().getBuilding(id);
        const tint = building === null || tintOf === null ? null : tintOf(building);
        if (tint === entry.tint) continue;
        entry.visual.setTint(entry.displayObject, tint);
        entry.tint = tint;
      }
      this.tinted = tintOf !== null;
    }

    this.yardFurniture.render(world, this.depth.revision, visibleBounds, zoom, view !== 'none');
    this.groundDetails.render(world, this.groundRevision, visibleBounds?.terrain ?? { minX: 0, maxX: mapWidth, minY: 0, maxY: map.getHeight() }, zoom);
    this.lastBounds = visibleBounds;
  }

  /** Draw order shared by everything in the building container. Valid after render(). */
  getDepthOrder(): DepthOrder {
    return this.depth;
  }

  /** The long bridges, in core. Valid after render(). */
  getSpans(): readonly BridgeSpan[] {
    return this.spans;
  }

  /** Returns the tiles that are part of a long bridge now and were not before, or the other way. */
  private updateSpans(world: CityView): number[] {
    this.spans = bridgeSpans(coreOf(world));
    const [turn, before] = [turnOf(world), this.slimDecks];
    this.slimDecks = new Set(this.spans.flatMap(({ tiles }) => tiles.map((tile) => { const { x, y } = turn.tile(tile); return y * world.getMap().getWidth() + x; })));
    return [...before, ...this.slimDecks].filter((index) => before.has(index) !== this.slimDecks.has(index));
  }

  /** The zone buildings as they are drawn now, for picking and for seeing through. */
  *pickTargets(world: CityView): Generator<FadeTarget> {
    const buildings = world.getMap().getBuildings();
    for (const [id, { displayObject, visual, resize }] of this.buildingById) {
      // Null for one demolished since the last frame: still drawn, but gone.
      const building = buildings.getBuilding(id);
      if (building === null) continue;
      // Not the lot's corner: a house can stand three tiles in front of it.
      const { x, y } = building.structureRect;
      yield {
        silhouette: visual.getSilhouette(displayObject), at: displayObject.position, z: displayObject.zIndex, tile: { x, y },
        resize: this.construction.isBuilding(resize) ? null : resize,
      };
    }
  }

  /** A building as it is drawn now, null if it is not in view. */
  drawn(id: number): Drawn | null {
    const entry = this.buildingById.get(id);
    return entry
      ? { body: entry.displayObject, silhouette: entry.visual.getSilhouette(entry.displayObject), standIn: this.construction.standIn(entry.resize) }
      : null;
  }

  private siteOf({ displayObject, visual, rect }: BuildingEntry): Site {
    const silhouette = visual.getSilhouette(displayObject);
    return {
      rect, at: { x: displayObject.x, y: displayObject.y }, top: groundMiddle(rect).y - silhouette.minY, silhouette, ...visual.getDrawings(displayObject),
    };
  }

  /** For what may go on being seen in the scaffolding: with drawings of its own, because the shared ones can be destroyed once no building has them. */
  private oldSiteOf(entry: BuildingEntry): Site {
    const site = this.siteOf(entry);
    return { ...site, drawings: site.drawings.map((drawing) => drawing.clone()) };
  }

  private unmountTile(index: number, entry: TileEntry): void {
    this.registry.getTerrain(entry.type).unmount(entry.displayObject);
    this.tiles.delete(index);
  }

  /**
   * Enqueue building ids that changed this tick.
   * Drained on the next render() call (incremental path).
   * No-op when fullDirty is pending (everything is redrawn then).
   */
  markBuildingsChanged(ids: ReadonlyArray<number>): void {
    if (ids.length === 0 || this.fullDirty) return;
    for (const id of ids) this.pendingBuildingChanges.push(id);
  }

  /** Draws those of the tiles again that are drawn at all. */
  private syncStale(indices: Iterable<number>, world: CityView): void {
    const map = world.getMap();
    for (const index of indices) {
      if (!this.tiles.has(index)) continue;
      const [x, y] = [index % map.getWidth(), Math.floor(index / map.getWidth())];
      const tile = map.getTile(x, y)!;
      this.syncTile(index, x, y, tile.type, tile.level, world);
    }
  }

  /**
   * Mount, update, or unmount-and-remount a single tile based on current state.
   * Terrain visual is never unmounted when a building is created on that tile —
   * both layers coexist (see file-level comment).
   */
  private syncTile(index: number, x: number, y: number, type: TileType, level: number, world: CityView): void {
    const terrain = world.getTerrain();
    const map = world.getMap();
    const existing = this.tiles.get(index);
    const visual = this.registry.getTerrain(type);
    const tileElevation = terrain.getTileElevation(x, y);
    const surface = surfaceOf(world);
    const renderHeight = surface.getRenderHeight(x, y);
    const cornerHeights = tileCornerHeights(surface, x, y);
    // Road auto-tiling reads orthogonal/diagonal neighbour types to pick a band
    // shape; developedNeighbors drives the road-tile sidewalk apron. Both probes
    // are ROAD-tiles-only — avoid closure churn on grass/dirt/park/zone/service.
    const roadNeighbors = type === TileType.ROAD
      ? (dx: number, dy: number) => map.getTile(x + dx, y + dy)?.type === TileType.ROAD
      : undefined;
    const developedNeighbors = type === TileType.ROAD
      ? (dx: number, dy: number) => { const t = map.getTile(x + dx, y + dy)?.type; return t !== undefined && isDevelopedLand(t); }
      : undefined;
    const heightAt = endlessHeights(terrain);
    const vertexHeight = (dx: number, dy: number) => heightAt(x + dx, y + dy);
    const turn = turnOf(world);
    const fronts = type === TileType.ROAD && this.view === 'none'
      ? (dx: number, dy: number) => frontAt(coreOf(world).getMap(), turn.coreTile({ x: x + dx, y: y + dy }))
      : undefined;
    const sameZone = isZoneType(type) && map.getBuildings().getBuildingAt(x, y) === null
      ? (dx: number, dy: number) => map.getTile(x + dx, y + dy)?.type === type
      : undefined;
    const slopeMark = slopeMarkAt(coreOf(world), turn.coreTile({ x, y }));
    const input = { x, y, type, level, tileElevation, renderHeight, cornerHeights, vertexHeight, turn, roadNeighbors, developedNeighbors, fronts, sameZone, slopeMark, slimDeck: this.slimDecks.has(index) };

    if (!existing) {
      const displayObject = visual.mount(input, this.terrainContainer);
      this.tiles.set(index, { type, displayObject });
    } else if (existing.type !== type) {
      // Type changed: unmount old, mount new
      const oldVisual = this.registry.getTerrain(existing.type);
      oldVisual.unmount(existing.displayObject);
      const displayObject = visual.mount(input, this.terrainContainer);
      this.tiles.set(index, { type, displayObject });
    } else {
      visual.update(input, existing.displayObject);
    }
  }

  /** Mount or update a building's visual. */
  private syncBuilding(building: BuildingView, world: CityView): void {
    const terrain = world.getTerrain();
    const visual = this.registry.getBuilding(building.type);
    const powered = isBuildingPowered(building, world.getPowerMap());
    const street = streetOf(world, building.structureRect, building.frontage);
    const input = {
      buildingId: building.id,
      type: building.type,
      level: building.level,
      density: building.density,
      structureRect: building.structureRect,
      frontage: building.frontage,
      turn: turnOf(world),
      street,
      renderHeight: terrain.getRenderHeight(building.structureRect.x, building.structureRect.y),
      abandoned: building.abandoned,
      powered,
    };

    const { structureRect: rect, level, density } = building;
    const state = { powered, street, rect, lot: lotBboxOf(building.footprint), ground: groundLook(building), grown: `${level}:${density}:${rect.x},${rect.y}:${rect.w}x${rect.h}` };
    const existing = this.buildingById.get(building.id);
    if (!existing) {
      const displayObject = visual.mount(input, this.buildingContainer);
      const resize = (height: number, opacity: number) => visual.setHeight(displayObject, height, opacity);
      this.buildingById.set(building.id, { ...state, displayObject, visual, tint: null, resize });
    } else {
      visual.update(input, existing.displayObject);
      Object.assign(existing, state);
    }
    this.syncYardCellsForBuilding(building, terrain);
  }

  /** Unmount a building by id and remove from the map. */
  private unmountBuilding(id: number, entry: BuildingEntry): void {
    this.construction.forget(entry.resize);
    // Route through visual.unmount so sibling Graphics (e.g. drop-shadow) are cleaned up too.
    entry.visual.unmount(entry.displayObject);
    this.buildingById.delete(id);
    this.unmountYardsForBuilding(id);
  }

  /** Mount or update yard polygons for all lot (footprint) cells of a building.
   * The building (in buildingContainer) draws on top, so its margin reveals the yard underneath. */
  private syncYardCellsForBuilding(building: BuildingView, terrain: TerrainView): void {
    // A lot can give up land while the building stands.
    if (building.footprint.length < this.countYards(building.id)) this.unmountYardsForBuilding(building.id);
    // Mount or update yards for all footprint cells.
    for (const [i, cell] of building.footprint.entries()) {
      const key = `${building.id}:${i}`;
      const existing = this.yardByKey.get(key);
      if (existing) {
        // Update — building may have changed type via merge etc.
        updateYardCell(existing.gfx, cell, building.type, terrain);
        existing.type = building.type;
      } else {
        const gfx = mountYardCell(this.terrainContainer, cell, building.type, terrain);
        this.yardByKey.set(key, { gfx, type: building.type });
      }
    }
  }

  private countYards(id: number): number {
    let count = 0;
    while (this.yardByKey.has(`${id}:${count}`)) count++;
    return count;
  }

  /** Remove all yard Graphics for a given building id. */
  private unmountYardsForBuilding(id: number): void {
    const prefix = `${id}:`;
    const toRemove: string[] = [];
    for (const key of this.yardByKey.keys()) {
      if (key.startsWith(prefix)) toRemove.push(key);
    }
    for (const key of toRemove) {
      const entry = this.yardByKey.get(key);
      if (entry) {
        entry.gfx.destroy();
        this.yardByKey.delete(key);
      }
    }
  }

  markDirty(): void {
    this.fullDirty = true;
  }

  /** The city is seen from another side: each piece of ground goes to its new place, where the next render() draws it again. */
  turned(from: Turn, to: Turn): void {
    this.tiles = new Map(Array.from(this.tiles, ([index, entry]) => {
      const { x, y } = to.tile(from.coreTile({ x: index % from.width, y: Math.floor(index / from.width) }));
      return [y * to.width + x, entry];
    }));
    this.markDirty();
  }

  /** Accumulate tiles that a tick or a tool changed for incremental rendering. No-op when coords is empty or fullDirty is already pending. */
  markTilesChanged(coords: ReadonlyArray<{ x: number; y: number }>): void {
    if (coords.length === 0 || this.fullDirty) return;
    for (const c of coords) this.pendingTileChanges.push(c);
  }

  destroy(): void {
    // Through the visual, because drawings shared by streets outlive this city and must not hold on to its tiles.
    for (const [index, entry] of this.tiles) this.unmountTile(index, entry);

    // Route through visual.unmount so sibling Graphics (e.g. drop-shadow) are cleaned up too.
    for (const { displayObject, visual } of this.buildingById.values()) {
      visual.unmount(displayObject);
    }
    this.buildingById.clear();

    for (const entry of this.yardByKey.values()) entry.gfx.destroy();
    this.yardByKey.clear();
    this.groundDetails.destroy();
    this.yardFurniture.destroy();

    // Let each registered visual destroy its own internal cache (e.g. shared
    // Graphics objects, texture atlases). TileRenderer must not reach into
    // visual internals — that is the registry contract.
    this.registry.disposeAll();
    // Containers are owned by PixiApp — destroyed via app.destroy() cascade.
  }
}
